// The adviser on a session's worker: after each answer a background task (`task.ts`) checks whether
// this is a moment to compact, and pages read its advice (`advice.ts`).
//
// Durable only tells that a run ended and awaits nothing (`onRunEnd`), so the hook leaves the work
// to the task.

import { contribute, defineFacet, withTicks } from "@earendil-works/pi-roam/v1";
import { GenerationTask, hook, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
  againWhen,
  HarnessSettings,
  type HeldThing,
  SessionHarness,
  thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { TypedModels } from "@earendil-works/pi-roam/v1/worker/providers";
import { serveAdvice } from "./advice.ts";
import { AdviserKind, type Settings } from "./contract.ts";
import { DISABLE_ENV, disabledByEnv } from "./disable.ts";
import { adviserPlugin } from "./plugin.ts";
import { adviserTask, keptTokens } from "./task.ts";

export default defineFacet((host) => {
  const disabled = disabledByEnv(process.env[DISABLE_ENV]);
  serveAdvice(host, disabled);
  contribute(host, adviserPlugin.id("agent"), (self) => {
    const session = self.registry(SessionHarness);
    const typed = self.registry(TypedModels);
    const run = self.registry(HarnessSettings);
    const { dir } = self.registry(WorkerRuntime).value;
    let nearest: HeldThing<typeof AdviserKind> | undefined;

    const settings = (): Settings | undefined => {
      const use = disabled ? undefined : withTicks(nearest?.ref, "use");
      return use === undefined || use.mode.value === "off"
        ? undefined
        : {
            mode: use.mode.value,
            minContextTokens: use.minContextTokens.value,
            contextBudgetTokens: use.contextBudgetTokens.value,
            autoAcknowledged: use.autoAcknowledged.value,
            logRequests: use.logRequests.value,
            profile: use.profile.value,
          };
    };
    const Adviser = adviserTask({
      settings,
      dir,
      typed: () => typed.value,
      keeps: (model, own) => keptTokens(model, own, run.value?.compaction),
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
        ...(settings() === undefined ? {} : { hooks: [afterAnswer] }),
        ...(use === undefined ? {} : { again: againWhen([use.mode], (mode) => mode) }),
      };
    });
  });
});
