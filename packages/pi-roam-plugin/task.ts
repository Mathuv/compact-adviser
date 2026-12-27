// What the adviser does after an answer: it may ask Jev whether the piece of work is finished, and
// if so tells the person, or starts Pi Roam's own compaction, which also decides what the summary
// says.
//
// It runs as a background task: it keeps the worker up, survives a restart and never holds the
// conversation. The person can write meanwhile; then the checkpoint is gone and nothing happens.

import type { Context } from "@earendil-works/pi-roam/v1";
import {
  CompactionEntry,
  type CompactionResult,
  type ContextView,
  type ConversationId,
  defineDoc,
  defineTask,
  type EntryId,
  LiveDoc,
  recordUsage,
  type TaskOutcome,
} from "@earendil-works/pi-roam/v1/worker";
import type { TypedModelAccess } from "@earendil-works/pi-roam/v1/worker/providers";
import { askJudge, findJudge, type Judged } from "./ask.ts";
import type { Settings } from "./contract.ts";
import {
  contextPressure,
  effectiveBudget,
  floorFor,
  JudgeError,
  qualifies,
  requestBody,
  score,
} from "./judge.ts";
import { JUDGE_MODEL } from "./judge-model.ts";
import { appendErrorLog, appendRequestLog, appendResponseLog } from "./log.ts";
import { adviserPlugin } from "./plugin.ts";
import { parseProfile } from "./profile.ts";
import { snapshot } from "./snapshot.ts";
import {
  cooldownReason,
  failed,
  initialState,
  type SessionState,
  settled,
  troubled,
} from "./state.ts";
import { transcript } from "./transcript.ts";

/** After a compaction that changed nothing: no immediate retry, as on the other hosts. */
const COMPACTION_RETRY_MS = 60_000;

/** The recent tokens a compaction has to keep: the judgment assumes Pi's ordinary recent tail. */
const KEPT_TOKENS = 20_000;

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
export type Host = {
  /** The settings; `undefined` while off. */
  settings(): Settings | undefined;
  typed(): TypedModelAccess | undefined;
  /** The recent tokens a compaction keeps in a conversation on `model` with settings `own`. */
  keeps(model: ModelName | undefined, own: CompactionChoice | undefined): number;
  /** Starts Pi Roam's own compaction and resolves with how it ended. */
  compact(conversation: ConversationId, context: Context): Promise<TaskOutcome<CompactionResult>>;
  /** Where the request log goes. */
  readonly dir: string;
};
type ModelName = { readonly provider: string; readonly modelId: string };
type Kept = { readonly keepRecentTokens?: number };
export type CompactionChoice = Kept & { readonly modelOverrides?: Readonly<Record<string, Kept>> };

/** The recent tokens kept, as Durable resolves them: a model's own value first, the conversation's before `run`'s. */
export function keptTokens(
  model: ModelName | undefined,
  own: CompactionChoice | undefined,
  run: CompactionChoice | undefined,
): number {
  const name = model === undefined ? "" : `${model.provider}/${model.modelId}`;
  return (
    own?.modelOverrides?.[name]?.keepRecentTokens ??
    run?.modelOverrides?.[name]?.keepRecentTokens ??
    own?.keepRecentTokens ??
    run?.keepRecentTokens ??
    KEPT_TOKENS
  );
}

export function adviserTask(host: Host) {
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
        /** Ends the task with `last` as its outcome and what `change` makes of the state. */
        const end = (last: string, change: (state: SessionState) => SessionState = (s) => s) =>
          runtime.commit(async (tx) => {
            const remembered = await tx.doc(Remembered, conversationId);
            Object.assign(remembered, { ...change(complete(remembered)), last });
            return DONE;
          }, context);

        const view = await checkpoint();
        const tokens = view === undefined ? undefined : contextTokens(view);
        if (view === undefined || tokens === undefined)
          return end("The conversation went on before it was judged");

        const agent = await runtime.agent(context);
        const { model } = agent;
        const window =
          model && runtime.models.getModel(model.provider, model.modelId)?.contextWindow;
        const compaction = CompactionEntry.is(view.head) ? view.head.id : null;
        let now = initialState(compaction);
        await runtime.commit(async (tx) => {
          const remembered = await tx.doc(Remembered, conversationId);
          now = settled(complete(remembered), {
            compaction,
            answer,
            tokens,
            model: model === undefined ? null : `${model.provider}/${model.modelId}`,
            window: window ?? null,
          });
          Object.assign(remembered, now);
          return undefined;
        }, context);

        const settings = host.settings();
        if (settings === undefined) return end("Off");
        if (tokens < settings.minContextTokens) return end(`Below the minimum: ${tokens} tokens`);
        const cooldown = cooldownReason(now, tokens, runtime.now());
        if (cooldown !== undefined) return end(cooldown);
        const shown = snapshot(transcript(view));
        if (shown.conversationTokens <= KEPT_TOKENS)
          return end("Nothing older than the recent messages");
        if (shown.checkpointKey === now.lastHintKey) return end("Hinted at this already");

        const typed = host.typed();
        const offer = await findJudge(typed, context);
        if (typed === undefined || offer === undefined)
          return end(`No model provider offers ${JUDGE_MODEL}`);
        // The server stores no profile that doesn't parse.
        const profile = parseProfile(settings.profile);
        const log = settings.logRequests ? logged : () => {};
        let body: string | undefined;
        log(() => {
          body = requestBody(shown.state, profile);
          appendRequestLog(host.dir, body);
        });
        let judged: Judged;
        try {
          judged = await askJudge(shown.state, profile, offer, typed, runtime, context);
        } catch (error) {
          // Stopped by a restart: the next worker judges again.
          if (runtime.signal.aborted) throw error;
          log(() => appendErrorLog(host.dir, error, body));
          const kind = error instanceof JudgeError ? error.kind : "unavailable";
          return end(`The judge failed: ${kind}`, (state) =>
            troubled(failed(state, runtime.now()), kind, answer),
          );
        }
        const { judgment, spent } = judged;
        if (spent !== undefined)
          await runtime.commit(async (tx) => {
            await recordUsage(tx, conversationId, "models", spent.model, spent.usage);
            return undefined;
          }, context);

        const limit = window ?? Number.NaN;
        const usage = contextPressure(tokens, limit, settings.contextBudgetTokens);
        log(() =>
          appendResponseLog(
            host.dir,
            body ?? requestBody(shown.state, profile),
            judgment,
            usage,
            profile,
            effectiveBudget(limit, settings.contextBudgetTokens),
          ),
        );
        const scored = `score ${score(judgment, profile).toFixed(2)}, floor ${floorFor(usage, profile).toFixed(2)}`;
        const answered = (state: SessionState): SessionState => ({
          ...state,
          failures: 0,
          retryAfter: 0,
          toldProblem: null,
        });
        if (!qualifies(judgment, usage, profile))
          return end(`Not a checkpoint: ${scored}`, answered);
        // The last look at both, with nothing awaited before what follows but its own commit.
        if ((await checkpoint()) === undefined)
          return end("The conversation went on while it was judged", answered);
        if (JSON.stringify(host.settings()) !== JSON.stringify(settings))
          return end("The settings changed while it was judged", answered);

        if (settings.mode === "hint")
          return end(`Hinted: ${scored}`, (state) => ({
            ...answered(state),
            lastHintKey: shown.checkpointKey,
            told: { kind: "hint", after: answer },
          }));

        if (host.keeps(model, agent.compaction) < KEPT_TOKENS)
          return end("Not compacted: fewer than 20k recent tokens are kept", (state) =>
            troubled(answered(state), "recent", answer),
          );
        const { status, result } = await host.compact(conversationId, context);
        // Pi finds nothing to summarize when all of the context is recent.
        if (result?.entryId === undefined && result?.submissionId === undefined)
          return end(
            status === "completed" ? "Nothing to compact" : `The compaction ${status}`,
            (state) => {
              const later = { ...answered(state), retryAfter: runtime.now() + COMPACTION_RETRY_MS };
              return status === "completed" ? later : troubled(later, "compaction", answer);
            },
          );
        const { head } = await runtime.context(conversationId, context);
        return end(`Compacted: ${scored}`, (state) => ({
          ...answered(state),
          told:
            head !== undefined && head.id > answer ? { kind: "compacted", after: head.id } : null,
        }));
      },
    },
    abort: (_task, runtime, context) =>
      runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
  });
}

/** A stored state with what an older version of this plugin did not store. */
export function complete(state: SessionState): SessionState {
  return { ...initialState(null), ...state };
}

/** Whether `answer` is the newest thing the model would see: nothing said after it, no compaction. */
function endsWith(view: ContextView, answer: EntryId): boolean {
  if (view.head !== undefined && view.head.id > answer) return false;
  return view.entries.findLast((_, index) => view.contributions[index]?.length)?.id === answer;
}

/** The context's size as the provider counted it for the answer it ends with. */
export function contextTokens(view: ContextView): number | undefined {
  const answer = view.messages.at(-1);
  if (answer?.role !== "assistant") return undefined;
  const { totalTokens, input, output, cacheRead, cacheWrite } = answer.usage;
  return totalTokens || input + output + cacheRead + cacheWrite;
}

/** Runs a write of the request log; one that fails never changes the judgment. */
function logged(write: () => void): void {
  try {
    write();
  } catch {
    // As on the other hosts: the log is a help, never a condition.
  }
}
