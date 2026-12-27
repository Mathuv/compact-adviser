// The adviser on a session's worker. After each answer it may ask Jev whether the piece of work is
// finished, and if so starts Pi Roam's own compaction, which also decides what the summary says.
//
// Durable only tells that a run ended and awaits nothing (`onRunEnd`), so the hook leaves the work
// to a background task: it keeps the worker up, survives a restart and never holds the
// conversation. The person can write meanwhile; then the checkpoint is gone and nothing is
// compacted.

import { type Context, contribute, defineFacet, withTicks } from "@earendil-works/pi-roam/v1";
import {
  CompactionEntry,
  type CompactionResult,
  type ContextView,
  type ConversationId,
  defineDoc,
  defineTask,
  type EntryId,
  GenerationTask,
  hook,
  LiveDoc,
  type Models,
  recordUsage,
  type TaskOutcome,
  type Usage,
} from "@earendil-works/pi-roam/v1/worker";
import {
  againWhen,
  type HeldThing,
  SessionHarness,
  thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type TypedModelAccess, TypedModels } from "@earendil-works/pi-roam/v1/worker/providers";
import { AdviserKind, type Budget, type Settings } from "./contract.ts";
import { DISABLE_ENV, disabledByEnv } from "./disable.ts";
import {
  contextPressure,
  floorFor,
  JudgeError,
  type Judgment,
  parseJudgment,
  QUESTIONS,
  qualifies,
  requestBody,
  score,
} from "./judge.ts";
import { JUDGE_MODEL } from "./judge-model.ts";
import { adviserPlugin } from "./plugin.ts";
import { snapshot } from "./snapshot.ts";
import { cooldownReason, failed, initialState, type SessionState, settled } from "./state.ts";
import { transcript } from "./transcript.ts";

/** Longer than the other hosts': nobody waits for it, and it includes asking Pi for the credential. */
const JUDGE_TIMEOUT_MS = 10_000;

/** After a compaction that changed nothing: no immediate retry, as on the other hosts. */
const COMPACTION_RETRY_MS = 60_000;

export const Remembered = defineDoc<SessionState>({
  kind: adviserPlugin.id("state"),
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "initial",
  initial: () => initialState(null),
  checkpointWhen: () => true,
});

type AdviserInput = { readonly answer: EntryId };

const DONE = {
  status: "terminal",
  outcome: { status: "completed", result: null },
} as const;

/** What the task needs of the session's worker, read at each use. */
type Host = {
  /** The settings while automatic compaction is on. */
  auto(): (Settings & Budget) | undefined;
  typed(): TypedModelAccess | undefined;
  /** Starts Pi Roam's own compaction and resolves with how it ended. */
  compact(conversation: ConversationId, context: Context): Promise<TaskOutcome<CompactionResult>>;
};

function adviserTask(host: Host) {
  return defineTask<AdviserInput, { phase: "judge" }, null>({
    name: adviserPlugin.id("judge"),
    version: 1,
    initial: () => ({ phase: "judge" }),
    phases: {
      judge: async (task, runtime, context) => {
        const { answer } = task.input;
        const { conversationId } = runtime;

        /** The context if `answer` is still where the conversation stands, idle. */
        const checkpoint = async (): Promise<ContextView | undefined> => {
          const view = await runtime.context(conversationId, context);
          const live = await runtime.snapshot(LiveDoc, conversationId, context);
          const busy = live?.run !== undefined || live?.compactions !== undefined;
          return !busy && endsWith(view, answer) ? view : undefined;
        };
        const end = (change: Partial<SessionState>) =>
          runtime.commit(async (tx) => {
            Object.assign(await tx.doc(Remembered, conversationId), change);
            return DONE;
          }, context);

        const view = await checkpoint();
        const tokens = view === undefined ? undefined : contextTokens(view);
        if (view === undefined || tokens === undefined)
          return end({ last: "The conversation went on before it was judged" });

        const compaction = CompactionEntry.is(view.head) ? view.head.id : null;
        let state = initialState(compaction);
        await runtime.commit(async (tx) => {
          const remembered = await tx.doc(Remembered, conversationId);
          state = settled({ ...remembered }, { compaction, answer, tokens });
          Object.assign(remembered, state);
          return undefined;
        }, context);

        const settings = host.auto();
        if (settings === undefined) return end({ last: "Off" });
        if (tokens < settings.minContextTokens)
          return end({ last: `Below the minimum: ${tokens} tokens` });
        const cooldown = cooldownReason(state, tokens, runtime.now());
        if (cooldown !== undefined) return end({ last: cooldown });
        const shown = snapshot(transcript(view));
        if (shown.conversationTokens <= 20000)
          return end({ last: "Nothing older than the recent messages" });

        let judged: Judged | undefined;
        try {
          judged = await judge(shown.state, host.typed(), runtime, context);
        } catch (error) {
          // Stopped by a restart, this commit is refused and the next worker judges again.
          const last = error instanceof JudgeError ? error.kind : String(error);
          return end({ ...failed(state, runtime.now()), last: `The judge failed: ${last}` });
        }
        if (judged === undefined) return end({ last: `No model provider offers ${JUDGE_MODEL}` });
        const { judgment, spent } = judged;
        if (spent !== undefined)
          await runtime.commit(async (tx) => {
            await recordUsage(tx, conversationId, "models", spent.model, spent.usage);
            return undefined;
          }, context);

        const { model } = await runtime.agent(context);
        const window =
          model && runtime.models.getModel(model.provider, model.modelId)?.contextWindow;
        const usage = contextPressure(tokens, window ?? Number.NaN, settings.contextBudgetTokens);
        const scored = `score ${score(judgment).toFixed(2)}, floor ${floorFor(usage).toFixed(2)}`;
        const answered = { failures: 0, retryAfter: 0 };
        if (!qualifies(judgment, usage))
          return end({ ...answered, last: `Not a checkpoint: ${scored}` });
        const latest = host.auto();
        if (latest === undefined || tokens < latest.minContextTokens)
          return end({ ...answered, last: "The settings changed while it was judged" });
        if ((await checkpoint()) === undefined)
          return end({ ...answered, last: "The conversation went on while it was judged" });

        const { status, result } = await host.compact(conversationId, context);
        // Pi finds nothing to summarize when all of the context is recent.
        const compacted = result?.entryId !== undefined || result?.submissionId !== undefined;
        return end(
          compacted
            ? { ...answered, last: `Compacted: ${scored}` }
            : {
                failures: 0,
                retryAfter: runtime.now() + COMPACTION_RETRY_MS,
                last: status === "completed" ? "Nothing to compact" : `The compaction ${status}`,
              },
        );
      },
    },
    abort: (_task, runtime, context) =>
      runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
  });
}

/** Whether `answer` is the newest thing the model would see: nothing said after it, no compaction. */
function endsWith(view: ContextView, answer: EntryId): boolean {
  if (view.head !== undefined && view.head.id > answer) return false;
  return view.entries.findLast((_, index) => view.contributions[index]?.length)?.id === answer;
}

/** The context's size as the provider counted it for the answer it ends with. */
function contextTokens(view: ContextView): number | undefined {
  const answer = view.messages.at(-1);
  if (answer?.role !== "assistant") return undefined;
  const { totalTokens, input, output, cacheRead, cacheWrite } = answer.usage;
  return totalTokens || input + output + cacheRead + cacheWrite;
}

type Judged = {
  readonly judgment: Judgment;
  /** What asking cost, by the name the conversation's usage lists it under. */
  readonly spent: { readonly model: string; readonly usage: Usage } | undefined;
};

/** Jev's judgment through the session's own model provider; `undefined` when none offers it. */
async function judge(
  state: ReturnType<typeof snapshot>["state"],
  typed: TypedModelAccess | undefined,
  { models, signal }: { readonly models: Models; readonly signal: AbortSignal },
  context: Context,
): Promise<Judged | undefined> {
  // Refuses a state too large to send, on every host alike.
  requestBody(state);
  const offers = (await typed?.list("classifier", undefined, context)) ?? [];
  for (const { provider, models: offered } of offers) {
    const id = offered.find(({ model }) => model === JUDGE_MODEL)?.model;
    if (typed === undefined || id === undefined) continue;
    const model = await typed.model(provider, id, "classifier", context);
    const timeout = AbortSignal.timeout(JUDGE_TIMEOUT_MS);
    const result = await models.classify(
      model,
      { state, questions: QUESTIONS },
      { signal: AbortSignal.any([signal, timeout]) },
    );
    if (result.stopReason !== "stop")
      throw timeout.aborted
        ? new JudgeError("timeout")
        : new Error(result.errorMessage ?? result.stopReason);
    const { usage } = result;
    return {
      judgment: parseJudgment({
        model: result.model,
        answers: result.answers,
        usage: { input_tokens: usage?.input ?? 0, output_tokens: usage?.output ?? 0 },
      }),
      spent: usage && { model: `${provider}/${id}`, usage },
    };
  }
  return undefined;
}

export default defineFacet((host) => {
  contribute(host, adviserPlugin.id("agent"), (self) => {
    const session = self.registry(SessionHarness);
    const typed = self.registry(TypedModels);
    const disabled = disabledByEnv(process.env[DISABLE_ENV]);
    let nearest: HeldThing<typeof AdviserKind> | undefined;

    const auto = (): (Settings & Budget) | undefined => {
      const use = disabled ? undefined : withTicks(nearest?.ref, "use");
      return use?.mode.value === "auto"
        ? {
            mode: "auto",
            minContextTokens: use.minContextTokens.value,
            contextBudgetTokens: use.contextBudgetTokens.value,
          }
        : undefined;
    };
    const Adviser = adviserTask({
      auto,
      typed: () => typed.value,
      compact: async (id, context) => {
        const durable = session.value?.durable;
        const conversation = await durable?.conversation(id, context);
        if (durable === undefined || conversation === undefined)
          return { status: "failed", error: { message: "The conversation is not open" } };
        const compaction = await conversation.compact(undefined, context);
        return (await durable.waitForTask(compaction, context)).state.outcome;
      },
    });
    const afterAnswer = hook(GenerationTask, {
      onRunEnd: async (end, api, context) => {
        if (end.kind !== "answered" || end.reason !== "answer" || end.cut !== undefined) return;
        const { conversationId } = api;
        await session.value?.durable.commit(async (tx) => {
          // A subagent's conversation ends with its report: nobody goes on in it.
          if ((await tx.conversation(conversationId))?.owner !== undefined) return;
          await tx.createTask(
            Adviser,
            { answer: end.answer },
            { ownership: { kind: "conversation" }, conversationId, background: true },
          );
        }, context);
      },
    });

    thingHarness(self, AdviserKind, (things) => {
      nearest = things.at(-1);
      const use = withTicks(nearest?.ref, "use");
      return {
        // Always there: a stored task finishes after a restart, also when switched off meanwhile.
        tasks: [Adviser],
        ...(auto() === undefined ? {} : { hooks: [afterAnswer] }),
        ...(use === undefined ? {} : { again: againWhen([use.mode], (mode) => mode) }),
      };
    });
  });
});
