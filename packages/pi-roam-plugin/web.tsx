// The settings on the page.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
  CompressIcon,
  ErrorLine,
  RowList,
  RowNote,
  SwitchRow,
  type ThingSettingsProps,
  thingPage,
  useAction,
  useMessages,
  useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { LimitRow } from "@earendil-works/pi-roam/v1/web/harness";
import { AdviserKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The context sizes offered; a different value stays offered beside them. */
const MINIMUMS: readonly number[] = [40_000, 100_000, 150_000, 200_000, 300_000, 400_000];
const BUDGETS: readonly number[] = [0, 100_000, 150_000, 200_000, 300_000, 400_000];

function AdviserSettings({ held, readOnly }: ThingSettingsProps<typeof AdviserKind>) {
  const { t } = useMessages(messages);
  const mode = useWatch(held.can.read?.mode);
  const minimum = useWatch(held.can.read?.minContextTokens);
  const budget = useWatch(held.can.read?.contextBudgetTokens);
  const edit = readOnly ? undefined : held.can.edit;
  const switched = useAction(held);
  const sized = useAction(held);
  const budgeted = useAction(held);
  if (mode === undefined || minimum === undefined || budget === undefined) return null;
  return (
    <>
      <RowList>
        <SwitchRow
          checked={mode === "auto"}
          description={t("autoLine")}
          label={t("auto")}
          onChange={
            edit === undefined || switched.pending
              ? undefined
              : (on) => switched.run((ctx) => edit.configure({ mode: on ? "auto" : "off" }, ctx))
          }
        />
        <LimitRow
          format={(count) => t("tokens", count)}
          label={t("minimum")}
          onPick={
            edit === undefined
              ? undefined
              : (minContextTokens) => sized.run((ctx) => edit.configure({ minContextTokens }, ctx))
          }
          pending={sized.pending}
          presets={MINIMUMS}
          value={minimum}
        />
        <LimitRow
          description={t("budgetLine")}
          format={(count) => (count === 0 ? t("noBudget") : t("tokens", count))}
          label={t("budget")}
          onPick={
            edit === undefined
              ? undefined
              : (contextBudgetTokens) =>
                  budgeted.run((ctx) => edit.configure({ contextBudgetTokens }, ctx))
          }
          pending={budgeted.pending}
          presets={BUDGETS}
          value={budget}
        />
      </RowList>
      <ErrorLine text={switched.error ?? sized.error ?? budgeted.error} />
      <RowNote>{t("consent")}</RowNote>
    </>
  );
}

export default defineFacet((_host, self) => {
  thingPage(self, AdviserKind, {
    title: messages.message("kindTitle"),
    icon: CompressIcon,
    views: [],
    configuration: true,
    settings: { component: AdviserSettings },
  });
  self.contribute(Translations, messages.translations);
});
