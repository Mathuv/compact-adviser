// The settings on the server: two stored values.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { AdviserKind, Budget, FIRST_BUDGET, FIRST_SETTINGS, Settings } from "./contract.ts";
import { adviserPlugin } from "./plugin.ts";

const Stored = adviserPlugin.thingValue(AdviserKind, "values", {
  version: 1,
  schema: Settings,
  empty: FIRST_SETTINGS,
});

const StoredBudget = adviserPlugin.thingValue(AdviserKind, "budget", {
  version: 1,
  schema: Budget,
  empty: FIRST_BUDGET,
});

export default defineFacet((host) => {
  thingServer(host, AdviserKind, {
    values: [Stored, StoredBudget],
    implement: ({ thing, self }) => {
      const stored = Stored.at(self, thing);
      const budget = StoredBudget.at(self, thing);
      return {
        mode: () => self.derive([stored.value], ([{ mode }]) => mode),
        minContextTokens: () =>
          self.derive([stored.value], ([{ minContextTokens }]) => minContextTokens),
        contextBudgetTokens: () =>
          self.derive([budget.value], ([{ contextBudgetTokens }]) => contextBudgetTokens),
        configure: async ({ mode, minContextTokens, contextBudgetTokens }, ctx) => {
          await stored.update((current) => {
            current.mode = mode ?? current.mode;
            current.minContextTokens = minContextTokens ?? current.minContextTokens;
            return current;
          }, ctx);
          if (contextBudgetTokens !== undefined)
            await budget.update((current) => {
              current.contextBudgetTokens = contextBudgetTokens;
              return current;
            }, ctx);
          return null;
        },
      };
    },
  });
});
