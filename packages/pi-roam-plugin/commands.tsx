// "Compact adviser…" in the command menu, in a session: what `/compact-adviser` is on other hosts.
// It says where the adviser stands, snoozes it here, and changes the settings, which hold for every
// session. Each choice that needs a value opens a page of its own.

import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
  CheckIcon,
  type Command,
  CompressIcon,
  useAction,
  useCommand,
  useHeld,
  useMessages,
} from "@earendil-works/pi-roam/v1/web";
import {
  CommandGroup,
  CommandItem,
  useCommandMenuQuery,
} from "@earendil-works/pi-roam/v1/web/commands";
import { type ReactNode, useEffect, useState } from "react";
import type { Place } from "./advice-part.tsx";
import { Advice, DEFAULT_MINIMUM, type Mode, type Status } from "./contract.ts";
import { contextPressure, effectiveBudget, floorFor } from "./judge.ts";
import { messages } from "./messages.ts";
import { adviserPlugin } from "./plugin.ts";
import { parseProfile } from "./profile.ts";
import { BUDGETS, MINIMUMS, offered, parseSize } from "./sizes.ts";
import { useAdviser } from "./use-adviser.ts";

export const CompactAdviser: Command = {
  id: adviserPlugin.id("open"),
  title: messages.message("command"),
  searchTerms: [messages.message("commandSnooze"), messages.message("commandStatus")],
  // Typing "compact" keeps Pi Roam's own Compact context… first.
  priority: -1,
  icon: CompressIcon,
};

const MODES: readonly Mode[] = ["hint", "auto", "off"];
const TOLD = ["told"] as const;

/** Offers the command while its session shows. */
export function AdviserCommands(place: Place) {
  useCommand(CompactAdviser, () => ({ page: <AdviserPage {...place} /> }));
  return null;
}

/** The command's first page. */
function AdviserPage(place: Place) {
  const { t } = useMessages(messages);
  const matches = useMatches();
  const settings = useAdviser(place.session);
  const advice = useHeld(Advice, place, TOLD);
  const here = useAction();
  const everywhere = useAction(settings);
  const send = advice.kind === "ready" ? advice.held.can.send : undefined;
  const told = advice.kind === "ready" ? advice.held.data.told : null;
  const edit = settings?.can.edit;
  const now = settings?.data;
  const page = (title: string, hint: string | undefined, shown: ReactNode) =>
    matches(title) ? (
      <CommandItem hint={hint} key={title} onPick={() => ({ page: shown })} title={title} />
    ) : null;
  return (
    <>
      <CommandGroup title={messages.message("hereTitle")}>
        {page(t("status"), undefined, <StatusPage {...place} />)}
        {send !== undefined && matches(t("snoozeLong")) ? (
          <CommandItem onPick={() => here.run((ctx) => send.snooze(ctx))} title={t("snoozeLong")} />
        ) : null}
        {send !== undefined && told !== null && matches(t("dismissLong")) ? (
          <CommandItem
            onPick={() => here.run((ctx) => send.dismiss(ctx))}
            title={t("dismissLong")}
          />
        ) : null}
      </CommandGroup>
      {now === undefined || edit === undefined ? null : (
        <CommandGroup title={messages.message("everywhereTitle")}>
          {page(t("mode"), t(now.mode), <ModePage {...place} />)}
          {page(
            t("minimum"),
            t("tokens", now.minContextTokens),
            <SizePage {...place} of="minContextTokens" />,
          )}
          {page(
            t("budget"),
            now.contextBudgetTokens === 0 ? t("noBudget") : t("tokens", now.contextBudgetTokens),
            <SizePage {...place} of="contextBudgetTokens" />,
          )}
          {matches(t("log")) ? (
            <CommandItem
              hint={t(now.logRequests ? "logOn" : "logOff")}
              onPick={() =>
                everywhere.run((ctx) => edit.configure({ logRequests: !now.logRequests }, ctx))
              }
              title={t("log")}
            />
          ) : null}
        </CommandGroup>
      )}
    </>
  );
}

/** The three modes; automatic, the first time, asks before it is on. */
function ModePage({ session }: Place) {
  const { t } = useMessages(messages);
  const matches = useMatches();
  const settings = useAdviser(session);
  const action = useAction(settings);
  const edit = settings?.can.edit;
  if (settings === undefined || edit === undefined) return null;
  const { mode, autoAcknowledged } = settings.data;
  return (
    <CommandGroup title={messages.message("mode")}>
      {MODES.filter((each) => matches(t(each))).map((each) => (
        <CommandItem
          icon={each === mode ? CheckIcon : undefined}
          key={each}
          onPick={() =>
            each === "auto" && !autoAcknowledged
              ? { page: <ConfirmAuto session={session} /> }
              : action.run((ctx) => edit.configure({ mode: each }, ctx))
          }
          title={t(each)}
        />
      ))}
    </CommandGroup>
  );
}

/** The question before the first automatic compaction. */
function ConfirmAuto({ session }: Pick<Place, "session">) {
  const { t } = useMessages(messages);
  const settings = useAdviser(session);
  const action = useAction(settings);
  const edit = settings?.can.edit;
  if (edit === undefined) return null;
  return (
    <CommandGroup title={messages.message("autoText")}>
      <CommandItem
        onPick={() =>
          action.run((ctx) => edit.configure({ mode: "auto", acknowledgeAuto: true }, ctx))
        }
        title={t("autoAct")}
      />
    </CommandGroup>
  );
}

/** The sizes offered for a setting, or the one typed. */
function SizePage({
  session,
  of,
}: Place & { readonly of: "minContextTokens" | "contextBudgetTokens" }) {
  const { t } = useMessages(messages);
  const query = useCommandMenuQuery();
  const matches = useMatches();
  const settings = useAdviser(session);
  const action = useAction(settings);
  const edit = settings?.can.edit;
  if (settings === undefined || edit === undefined) return null;
  const now = settings.data[of];
  const typed = parseSize(query);
  const presets = of === "minContextTokens" ? MINIMUMS : BUDGETS;
  const name = (count: number) => (count === 0 ? t("noBudget") : t("tokens", count));
  const counts =
    typed === undefined ? offered(presets, now).filter((count) => matches(name(count))) : [typed];
  return (
    <CommandGroup
      title={messages.message(
        counts.length === 0
          ? "otherInvalid"
          : of === "minContextTokens"
            ? "minimumPick"
            : "budgetPick",
      )}
    >
      {counts.map((count) => (
        <CommandItem
          hint={of === "minContextTokens" && count === DEFAULT_MINIMUM ? t("shipped") : undefined}
          icon={count === now ? CheckIcon : undefined}
          key={count}
          onPick={() => action.run((ctx) => edit.configure({ [of]: count }, ctx))}
          title={name(count)}
        />
      ))}
    </CommandGroup>
  );
}

const STATUS_READ = [] as const;

/** Where the adviser stands here, asked once as the page opens. */
function StatusPage(place: Place) {
  const { t } = useMessages(messages);
  const settings = useAdviser(place.session);
  const advice = useHeld(Advice, place, STATUS_READ);
  const read = advice.kind === "ready" ? advice.held.can.read : undefined;
  const { run, error } = useAction();
  const [status, setStatus] = useState<Status>();
  useEffect(() => {
    if (read === undefined) return;
    void run((ctx) => read.status({}, ctx)).then((result) => {
      if (result.kind === "done") setStatus(result.value);
    });
  }, [read, run]);
  if (error !== undefined)
    return <CommandGroup title={messages.message("errorText", error)}>{null}</CommandGroup>;
  if (status === undefined || settings === undefined) return null;
  const now = settings.data;
  const { tokens, window } = status;
  const limit = window ?? Number.NaN;
  const usage = contextPressure(tokens ?? Number.NaN, limit, now.contextBudgetTokens);
  const budget = effectiveBudget(limit, now.contextBudgetTokens) > 0;
  const rows: readonly (readonly [string, string])[] = [
    [t("mode"), t(now.mode)],
    [
      t("context"),
      tokens === null
        ? t("contextUnknown")
        : Number.isNaN(usage)
          ? t("tokens", tokens)
          : t("contextOf", tokens, Math.round(usage * 100), budget ? "budget" : "window"),
    ],
    [t("minimum"), t("tokens", now.minContextTokens)],
    [
      t("budget"),
      now.contextBudgetTokens === 0 ? t("noBudget") : t("tokens", now.contextBudgetTokens),
    ],
    [t("floor"), floorFor(usage, parseProfile(now.profile)).toFixed(2)],
    [t("judge"), t(status.judge ? "judgeReady" : "judgeMissing")],
    [t("waiting"), status.waiting ?? t("waitingNone")],
    [t("last"), status.last ?? t("lastNone")],
    [t("log"), now.logRequests ? status.log : t("logOff")],
  ];
  return (
    <CommandGroup
      title={
        window !== null && now.minContextTokens >= window
          ? messages.message("minimumTooLarge")
          : messages.message("status")
      }
    >
      {rows.map(([name, value]) => (
        // Nothing to pick: a press leaves the page as it is.
        <CommandItem key={name} hint={value} onContinue={() => {}} title={name} />
      ))}
    </CommandGroup>
  );
}

/** Whether a choice's title matches what is typed; every one while nothing is. */
function useMatches(): (title: string) => boolean {
  const query = useCommandMenuQuery();
  return (title) => query === "" || rankLabel(query, title) > 0;
}
