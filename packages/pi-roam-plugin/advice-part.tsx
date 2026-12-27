// The adviser in a session: under its composer, what it has to tell the person, and nothing else.
// It is drawn on the page alone, so neither the transcript nor the model ever has it. A hint shows
// only to a person who may compact the conversation: anyone else could do nothing about it.

import { Notice } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { AdviserCommands } from "./commands.tsx";
import { Advice } from "./contract.ts";
import { messages } from "./messages.ts";
import type { Problem } from "./state.ts";
import { useAdviser } from "./use-adviser.ts";

/** A conversation of a session: what `Advice` and `AgentConversation` are held by. */
export type Place = { readonly session: SessionId; readonly conversation: ConversationKey };

export const ADVICE_READ = ["on", "told"] as const;
const NO_READ = [] as const;

/** The part of every composer; nothing outside a session's. */
export function AdvicePart({ where }: ComposerButtonProps) {
  const { session, conversation } = where;
  if (session === undefined || conversation === undefined) return null;
  return <AdviceIn conversation={conversation} session={session} />;
}

function AdviceIn({ session, conversation }: Place) {
  const { t } = useMessages(messages);
  const advice = useHeld(Advice, { session, conversation }, ADVICE_READ);
  const feed = useHeld(AgentConversation, { session, conversation }, NO_READ);
  const settings = useAdviser(session);
  const compacting = useAction();
  const telling = useAction();
  if (advice.kind !== "ready" || !advice.held.data.on) return null;
  const { told } = advice.held.data;
  const { send } = advice.held.can;
  const configure = feed.kind === "ready" ? feed.held.can.configure : undefined;
  const mode = settings?.data.mode;
  const commands = <AdviserCommands conversation={conversation} session={session} />;
  const error = compacting.error ?? telling.error;
  // A hint belongs to hint mode; what went wrong or was done stays true after a change of mode.
  const shown = told?.kind === "hint" && (mode !== "hint" || !configure) ? null : told;
  if ((shown === null || mode === "off") && error === undefined) return commands;
  return (
    <>
      {commands}
      {shown === null ? null : (
        <Notice.Root
          data-compact-adviser={shown.kind}
          key={shown.after}
          onClose={() => void telling.run((ctx) => send?.dismiss(ctx) ?? Promise.resolve())}
          semantic={shown.kind === "problem" ? "warning" : "information"}
        >
          <Notice.Icon />
          <Notice.Title>
            {shown.kind === "problem"
              ? t(problemText(shown.problem))
              : t(shown.kind === "hint" ? "hinted" : "compactedNow")}
          </Notice.Title>
          {shown.kind === "hint" && configure !== undefined ? (
            <Notice.Actions>
              <Notice.Action
                disabled={compacting.pending}
                onClick={() => void compacting.run((ctx) => configure.compact({}, ctx))}
              >
                {t("compact")}
              </Notice.Action>
              {send === undefined ? null : (
                <Notice.Action onClick={() => void telling.run((ctx) => send.snooze(ctx))}>
                  {t("snooze")}
                </Notice.Action>
              )}
            </Notice.Actions>
          ) : null}
          {send === undefined ? null : <Notice.Close aria-label={t("dismiss")} />}
        </Notice.Root>
      )}
      <ErrorLine text={error} />
    </>
  );
}

/** The message saying `problem` (`messages.ts`). */
function problemText(problem: Problem) {
  return `problem_${problem === "rate-limit" ? "ratelimit" : problem}` as const;
}
