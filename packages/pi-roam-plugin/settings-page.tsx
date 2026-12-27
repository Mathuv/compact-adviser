// The settings on the page: the kind's Settings part.

import {
  ConfirmSheet,
  ErrorLine,
  InputRow,
  PickRow,
  RowList,
  RowNote,
  SwitchRow,
  type ThingSettingsProps,
  useAction,
  useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { AdviserKind, Mode } from "./contract.ts";
import { messages } from "./messages.ts";
import { BUDGETS, MINIMUMS, offered, parseSize } from "./sizes.ts";

/** What the settings show: all of them. */
export const SETTINGS_READ = [
  "mode",
  "minContextTokens",
  "contextBudgetTokens",
  "autoAcknowledged",
  "logRequests",
  "profile",
] as const;

export function AdviserSettings({
  held,
  readOnly,
}: ThingSettingsProps<typeof AdviserKind, typeof SETTINGS_READ>) {
  const { t } = useMessages(messages);
  const { mode, minContextTokens, contextBudgetTokens, autoAcknowledged, logRequests, profile } =
    held.data;
  const edit = readOnly ? undefined : held.can.edit;
  const action = useAction(held);
  const [asking, setAsking] = useState(false);
  const pickMode = (picked: Mode) => {
    if (picked === "auto" && !autoAcknowledged) setAsking(true);
    else void action.run((ctx) => edit?.configure({ mode: picked }, ctx) ?? Promise.resolve());
  };
  return (
    <>
      <RowList>
        <PickRow
          data={{ "data-compact-adviser-mode": mode }}
          label={t("mode")}
          onPick={edit === undefined ? undefined : pickMode}
          options={[
            { value: "hint", label: t("hint") },
            { value: "auto", label: t("auto") },
            { value: "off", label: t("off") },
          ]}
          pending={action.pending}
          presentation="dropdown"
          value={mode}
        />
        <SizeRow
          format={(count) => t("tokens", count)}
          data={{ "data-compact-adviser-minimum": String(minContextTokens) }}
          label={t("minimum")}
          onPick={
            edit &&
            ((count) => action.run((ctx) => edit.configure({ minContextTokens: count }, ctx)))
          }
          presets={MINIMUMS}
          value={minContextTokens}
        />
        <SizeRow
          format={(count) => (count === 0 ? t("noBudget") : t("tokens", count))}
          data={{ "data-compact-adviser-budget": String(contextBudgetTokens) }}
          label={t("budget")}
          onPick={
            edit &&
            ((count) => action.run((ctx) => edit.configure({ contextBudgetTokens: count }, ctx)))
          }
          presets={BUDGETS}
          value={contextBudgetTokens}
        />
      </RowList>
      {/* Below the rows, not in them: a description there leaves no room for the value. */}
      <RowNote>{t("sizesLine")}</RowNote>
      <RowList>
        <SwitchRow
          checked={logRequests}
          description={t("logLine")}
          label={t("log")}
          onChange={
            edit && ((on) => void action.run((ctx) => edit.configure({ logRequests: on }, ctx)))
          }
        />
        <ProfileRow
          key={profile}
          onSave={
            edit && ((text) => void action.run((ctx) => edit.configure({ profile: text }, ctx)))
          }
          profile={profile}
        />
      </RowList>
      {edit === undefined ? null : <RowNote>{t("profileLine")}</RowNote>}
      <ErrorLine text={action.error} />
      <RowNote>{t("consent")}</RowNote>
      {asking && edit !== undefined ? (
        <ConfirmSheet
          act={t("autoAct")}
          danger={false}
          data={{ "data-compact-adviser-confirm": "" }}
          onClose={() => setAsking(false)}
          onConfirm={(ctx) => edit.configure({ mode: "auto", acknowledgeAuto: true }, ctx)}
          text={t("autoText")}
          title={t("autoTitle")}
        />
      ) : null}
    </>
  );
}

const OTHER = "other";

type SizeRowProps = {
  readonly data: Readonly<Record<`data-${string}`, string>>;
  readonly label: string;
  readonly presets: readonly number[];
  readonly value: number;
  readonly format: (count: number) => string;
  /** None: read only. */
  readonly onPick: ((count: number) => unknown) | undefined;
};

/** A context size: one of `presets`, or one the person types after picking "Another size…". */
function SizeRow({ data, label, presets, value, format, onPick }: SizeRowProps) {
  const { t } = useMessages(messages);
  /** What was typed so far; `undefined`: nothing is being typed. */
  const [typed, setTyped] = useState<string>();
  const [wrong, setWrong] = useState(false);
  const save = () => {
    const count = parseSize(typed ?? "");
    setWrong(count === undefined);
    if (count === undefined) return;
    setTyped(undefined);
    onPick?.(count);
  };
  return (
    <>
      <PickRow
        data={data}
        label={label}
        onPick={
          onPick &&
          ((picked: string) => {
            setWrong(false);
            setTyped(picked === OTHER ? "" : undefined);
            if (picked !== OTHER) onPick(Number(picked));
          })
        }
        options={[
          ...offered(presets, value).map((count) => ({
            value: String(count),
            label: format(count),
          })),
          ...(onPick === undefined ? [] : [{ value: OTHER, label: t("otherSize") }]),
        ]}
        presentation="dropdown"
        value={typed === undefined ? String(value) : OTHER}
      />
      {typed === undefined ? null : (
        <InputRow
          autoFocus
          data={{ "data-compact-adviser-size": "" }}
          description={wrong ? t("otherInvalid") : undefined}
          label={t("otherLabel")}
          onChange={setTyped}
          onSubmit={save}
          value={typed}
        />
      )}
    </>
  );
}

/** The judge profile's text, saved with Enter; nothing for a reader where none is set. */
function ProfileRow({
  profile,
  onSave,
}: {
  readonly profile: string;
  readonly onSave: ((text: string) => void) | undefined;
}) {
  const { t } = useMessages(messages);
  const [text, setText] = useState(profile);
  if (onSave === undefined) return null;
  return (
    <InputRow label={t("profile")} onChange={setText} onSubmit={() => onSave(text)} value={text} />
  );
}
