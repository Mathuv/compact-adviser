// The settings as the plugin first stored them, before hints: automatic compaction or nothing.
// Only `update.test.ts` uses it. A Pi that ran this has such data, so it never changes.

import {
  defineFacet,
  editor,
  int,
  method,
  obj,
  oneOf,
  opt,
  type Static,
  viewer,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { messages } from "../messages.ts";
import { adviserPlugin } from "../plugin.ts";

const Mode = oneOf("auto", "off");
const mode = { mode: Mode, minContextTokens: int({ min: 1 }) };
const budget = { contextBudgetTokens: int({ min: 0 }) };

export const FirstKind = adviserPlugin.thing("settings", {
  version: 1,
  state: { ...mode, ...budget },
  methods: {
    configure: method(
      obj({
        mode: opt(Mode),
        minContextTokens: opt(int({ min: 1 })),
        contextBudgetTokens: opt(int({ min: 0 })),
      }),
    ),
  },
  ticks: {
    read: {
      label: messages.message("tickRead"),
      gives: ["mode", "minContextTokens", "contextBudgetTokens"],
      atLeast: viewer,
    },
    use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
    edit: {
      label: messages.message("tickEdit"),
      for: "people",
      gives: ["read", "configure"],
      atLeast: editor,
    },
  },
  seed: { name: "Compact adviser", input: {} },
});

const StoredMode = obj(mode);
const ModeValue = adviserPlugin.thingValue(FirstKind, "values", {
  version: 1,
  schema: StoredMode,
  empty: { mode: "off", minContextTokens: 40000 } as Static<typeof StoredMode>,
});
const BudgetValue = adviserPlugin.thingValue(FirstKind, "budget", {
  version: 1,
  schema: obj(budget),
  empty: { contextBudgetTokens: 200000 },
});

export default defineFacet((host) => {
  thingServer(host, FirstKind, {
    values: [ModeValue, BudgetValue],
    implement: ({ thing, self }) => {
      const stored = ModeValue.at(self, thing);
      const size = BudgetValue.at(self, thing);
      return {
        mode: () => self.derive([stored.value], ([value]) => value.mode),
        minContextTokens: () => self.derive([stored.value], ([value]) => value.minContextTokens),
        contextBudgetTokens: () =>
          self.derive([size.value], ([value]) => value.contextBudgetTokens),
        configure: async ({ contextBudgetTokens, ...change }, ctx) => {
          await stored.update((current) => Object.assign(current, change), ctx);
          if (contextBudgetTokens !== undefined)
            await size.update(() => ({ contextBudgetTokens }), ctx);
          return null;
        },
      };
    },
  });
});
