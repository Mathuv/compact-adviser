// The settings on the server: one stored value.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { AdviserKind, FIRST_SETTINGS, Settings } from "./contract.ts";
import { adviserPlugin } from "./plugin.ts";

const Stored = adviserPlugin.thingValue(AdviserKind, "values", {
  version: 1,
  schema: Settings,
  empty: FIRST_SETTINGS,
});

export default defineFacet((host) => {
  thingServer(host, AdviserKind, {
    values: [Stored],
    implement: ({ thing, self }) => {
      const stored = Stored.at(self, thing);
      return {
        mode: () => self.derive([stored.value], ([{ mode }]) => mode),
        minContextTokens: () =>
          self.derive([stored.value], ([{ minContextTokens }]) => minContextTokens),
        configure: async ({ mode, minContextTokens }, ctx) => {
          await stored.update((current) => {
            current.mode = mode ?? current.mode;
            current.minContextTokens = minContextTokens ?? current.minContextTokens;
            return current;
          }, ctx);
          return null;
        },
      };
    },
  });
});
