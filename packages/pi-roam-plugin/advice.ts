// The adviser's advice on one conversation, for the pages showing it: what the task told the person
// (`task.ts`) while it still holds, and where the adviser stands for a person who asks.

import {
  type Context,
  type FacetHost,
  invalid,
  type PiRoamPrincipal,
  until,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import {
  admitBySessionAccess,
  type Conversation,
  type ConversationView,
  LiveDoc,
  WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { TypedModels } from "@earendil-works/pi-roam/v1/worker/providers";
import { findJudge } from "./ask.ts";
import { Advice } from "./contract.ts";
import { requestLogPath } from "./log.ts";
import { cooldownReason, type SessionState, snoozed, type Told } from "./state.ts";
import { complete, contextTokens, Remembered } from "./task.ts";

/** Serves `Advice` on the session's worker; `disabled`: by the environment, so it is never on. */
export function serveAdvice(host: FacetHost<PiRoamPrincipal>, disabled: boolean): void {
  host.serve(
    Advice,
    ({ conversation }, _principal, _admitted, self) => {
      const id = conversationId(conversation);
      const harness = self.registry(SessionHarness);
      const typed = self.registry(TypedModels);
      const { dir } = self.registry(WorkerRuntime).value;
      self.retryOn(harness);

      const open = async (
        ctx: Context,
      ): Promise<{ at: OpenHarness; conversation: Conversation }> => {
        const at = await until(harness, (found) => found !== undefined, ctx);
        const found = await at?.durable.conversation(id, ctx);
        if (at === undefined || found === undefined)
          throw invalid("args", `compact-adviser: no conversation ${conversation} here`);
        return { at, conversation: found };
      };
      const change = async (to: (state: SessionState) => SessionState, ctx: Context) => {
        const { at } = await open(ctx);
        await at.durable.commit(async (tx) => {
          const remembered = await tx.doc(Remembered, id);
          Object.assign(remembered, to(complete(remembered)));
        }, ctx);
        return null;
      };

      const view = self.follow(harness, async (at: OpenHarness, observer, ctx) => {
        if ((await at.durable.conversation(id, ctx)) === undefined)
          return { value: null, detach: () => {} };
        return at.durable.observeConversation(id, observer, ctx);
      });
      const remembered = self.follow(harness, async (at: OpenHarness, observer, ctx) => {
        if ((await at.durable.conversation(id, ctx)) === undefined)
          return { value: null, detach: () => {} };
        const observed = await at.durable.observeDoc(Remembered, id, observer, ctx);
        if (observed !== undefined) return observed;
        // Durable only observes a document that is there.
        await at.durable.commit(async (tx) => void (await tx.doc(Remembered, id)), ctx);
        const made = await at.durable.observeDoc(Remembered, id, observer, ctx);
        return made ?? { value: null, detach: () => {} };
      });

      return {
        on: () =>
          self.derive(
            [view],
            // A subagent's conversation ends with its report: nobody goes on in it.
            ([shown]) => !disabled && shown !== null && shown.conversation.owner === undefined,
          ),
        told: () =>
          self.derive([view, remembered], ([shown, state]) =>
            shown === null || state === null ? null : stillTold(shown, state.told ?? null),
          ),
        status: async (_, ctx) => {
          const { at, conversation: found } = await open(ctx);
          const state = complete((await at.durable.snapshot(Remembered, id, ctx)) ?? NOTHING);
          const tokens = contextTokens(await found.context(ctx)) ?? null;
          return {
            tokens,
            window: state.window,
            waiting: cooldownReason(state, tokens ?? 0, Date.now()) ?? null,
            judge: (await findJudge(typed.value, ctx)) !== undefined,
            last: state.last,
            log: requestLogPath(dir),
          };
        },
        dismiss: (ctx) => change((state) => ({ ...state, told: null }), ctx),
        snooze: (ctx) => change(snoozed, ctx),
      };
    },
    { admit: admitBySessionAccess(Advice) },
  );
}

/** What `complete` fills up where nothing is remembered yet. */
const NOTHING = {} as SessionState;

/** `told` while nothing was said since and the conversation rests; else `null`. */
function stillTold(view: ConversationView, told: Told | null): Told | null {
  if (told === null) return null;
  const live = view.docs[LiveDoc.definition.kind];
  if (live?.run !== undefined || live?.compactions !== undefined) return null;
  const newest = view.entries.findLast(({ model }) => model !== undefined && model.length > 0);
  return newest?.id === told.after ? told : null;
}
