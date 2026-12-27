// The settings on the server: three stored values.

import { defineFacet, invalid, type Static } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import {
  AdviserKind,
  FIRST_BUDGET,
  FIRST_MODE,
  FIRST_REST,
  StoredBudget,
  StoredMode,
  StoredRest,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { adviserPlugin } from "./plugin.ts";
import { parseProfile } from "./profile.ts";

const ModeValue = adviserPlugin.thingValue(AdviserKind, "values", {
  version: 2,
  schema: StoredMode,
  empty: FIRST_MODE,
  // Version 1 had no `hint`; what it stored is as valid now.
  migrate: (old) => old as Static<typeof StoredMode>,
});

const BudgetValue = adviserPlugin.thingValue(AdviserKind, "budget", {
  version: 1,
  schema: StoredBudget,
  empty: FIRST_BUDGET,
});

const RestValue = adviserPlugin.thingValue(AdviserKind, "rest", {
  version: 1,
  schema: StoredRest,
  empty: FIRST_REST,
});

export default defineFacet((host) => {
  thingServer(host, AdviserKind, {
    values: [ModeValue, BudgetValue, RestValue],
    implement: ({ thing, self }) => {
      const mode = ModeValue.at(self, thing);
      const budget = BudgetValue.at(self, thing);
      const rest = RestValue.at(self, thing);
      return {
        mode: () => self.derive([mode.value], ([value]) => value.mode),
        minContextTokens: () => self.derive([mode.value], ([value]) => value.minContextTokens),
        contextBudgetTokens: () =>
          self.derive([budget.value], ([value]) => value.contextBudgetTokens),
        // A Pi that ran automatically before this was stored had a person switch it on.
        autoAcknowledged: () =>
          self.derive(
            [mode.value, rest.value],
            ([{ mode }, { autoAcknowledged }]) => autoAcknowledged || mode === "auto",
          ),
        logRequests: () => self.derive([rest.value], ([value]) => value.logRequests),
        profile: () => self.derive([rest.value], ([value]) => value.profile),
        configure: async (change, ctx) => {
          if (change.profile !== undefined) checkProfile(change.profile);
          const was = mode.value.value.mode;
          const acknowledged =
            rest.value.value.autoAcknowledged || was === "auto" || change.acknowledgeAuto === true;
          if (change.mode === "auto" && !acknowledged)
            throw invalid(
              "args",
              "compact-adviser: automatic compaction needs a person's consent",
              {
                message: messages.message("autoUnconfirmed"),
              },
            );
          const touchesAuto =
            change.mode !== undefined && (change.mode === "auto" || was === "auto");
          if (touchesAuto || change.logRequests !== undefined || change.profile !== undefined)
            await rest.update((current) => {
              if (touchesAuto) current.autoAcknowledged = true;
              current.logRequests = change.logRequests ?? current.logRequests;
              current.profile = change.profile?.trim() ?? current.profile;
              return current;
            }, ctx);
          if (change.contextBudgetTokens !== undefined) {
            const { contextBudgetTokens } = change;
            await budget.update((current) => {
              current.contextBudgetTokens = contextBudgetTokens;
              return current;
            }, ctx);
          }
          if (change.mode !== undefined || change.minContextTokens !== undefined)
            await mode.update((current) => {
              current.mode = change.mode ?? current.mode;
              current.minContextTokens = change.minContextTokens ?? current.minContextTokens;
              return current;
            }, ctx);
          return null;
        },
      };
    },
  });
});

/** Refuses a profile the judge could not use, so a stored one always works. */
function checkProfile(profile: string): void {
  try {
    parseProfile(profile.trim());
  } catch {
    throw invalid("args", "compact-adviser: not a judge profile", {
      message: messages.message("profileInvalid"),
    });
  }
}
