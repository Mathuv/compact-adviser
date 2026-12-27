// The compact adviser's settings: one thing in Pi, seeded with automatic compaction off. A person
// switching it on is the consent automatic compaction needs, so agents can't.

import {
  editor,
  int,
  method,
  obj,
  oneOf,
  opt,
  type Static,
  viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { adviserPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** `auto`: compacts after a qualifying judgment. `off`: asks nothing and does nothing. */
export const Mode = oneOf("auto", "off");

export const MinContextTokens = int({ min: 1 });

export const Settings = obj({ mode: Mode, minContextTokens: MinContextTokens });
export type Settings = Static<typeof Settings>;

export const FIRST_SETTINGS: Settings = { mode: "off", minContextTokens: 40000 };

export const AdviserKind = adviserPlugin.thing("settings", {
  version: 1,
  state: { mode: Mode, minContextTokens: MinContextTokens },
  methods: {
    configure: method(obj({ mode: opt(Mode), minContextTokens: opt(MinContextTokens) })),
  },
  ticks: {
    read: {
      label: messages.message("tickRead"),
      gives: ["mode", "minContextTokens"],
      atLeast: viewer,
    },
    use: {
      label: messages.message("tickUse"),
      for: "agents",
      gives: ["read"],
      atLeast: viewer,
    },
    edit: {
      label: messages.message("tickEdit"),
      for: "people",
      gives: ["read", "configure"],
      atLeast: editor,
    },
  },
  seed: { name: "Compact adviser", input: {} },
});
