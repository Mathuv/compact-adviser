// The compact adviser's settings, one thing in Pi, and its advice on a conversation, served by the
// session's worker. Only people change the settings: whose conversations are judged, and whether a
// judgment may compact by itself, is never an agent's choice.

import {
  bool,
  editor,
  int,
  lit,
  method,
  nul,
  num,
  obj,
  oneOf,
  opt,
  Session,
  SessionId,
  type Static,
  str,
  union,
  viewer,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { adviserPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/**
 * What follows a qualifying judgment. `hint`: the person is told. `auto`: the session is compacted.
 * `off`: nothing is asked or done.
 */
export const Mode = oneOf("hint", "auto", "off");
export type Mode = Static<typeof Mode>;

export const MinContextTokens = int({ min: 1 });

/** The context size at which the score's floor is lowest; 0: none, the model's window counts. */
export const ContextBudgetTokens = int({ min: 0 });

/** A judge profile as JSON text (docs/judge-profiles.md); empty: the shipped judge. */
export const Profile = str({ max: 4096 });

const MODE_AND_MINIMUM = { mode: Mode, minContextTokens: MinContextTokens };
const BUDGET = { contextBudgetTokens: ContextBudgetTokens };
const REST = {
  /** A person confirmed automatic compaction once, so it can be switched on again without asking. */
  autoAcknowledged: bool(),
  logRequests: bool(),
  profile: Profile,
};

/** All settings, as the worker reads them. */
export const Settings = obj({ ...MODE_AND_MINIMUM, ...BUDGET, ...REST });
export type Settings = Static<typeof Settings>;

// Stored in three parts. A changed shape needs a higher version in `server.ts`, a migration from the
// one before and a case in `test/update.test.ts`: Pi refuses the settings otherwise.
export const StoredMode = obj(MODE_AND_MINIMUM);
export const StoredBudget = obj(BUDGET);
export const StoredRest = obj(REST);

export const DEFAULT_MINIMUM = 40000;
export const FIRST_MODE: Static<typeof StoredMode> = {
  mode: "hint",
  minContextTokens: DEFAULT_MINIMUM,
};
export const FIRST_BUDGET: Static<typeof StoredBudget> = { contextBudgetTokens: 200000 };
export const FIRST_REST: Static<typeof StoredRest> = {
  autoAcknowledged: false,
  logRequests: false,
  profile: "",
};

export const AdviserKind = adviserPlugin.thing("settings", {
  // 1: without hints, request log and judge profile.
  version: 2,
  state: { ...MODE_AND_MINIMUM, ...BUDGET, ...REST },
  methods: {
    /** `auto` is refused until a person confirmed it: `acknowledgeAuto` with it says they did. */
    configure: method(
      obj({
        mode: opt(Mode),
        acknowledgeAuto: opt(lit(true)),
        minContextTokens: opt(MinContextTokens),
        contextBudgetTokens: opt(ContextBudgetTokens),
        logRequests: opt(bool()),
        profile: opt(Profile),
      }),
    ),
  },
  ticks: {
    read: {
      label: messages.message("tickRead"),
      gives: [
        "mode",
        "minContextTokens",
        "contextBudgetTokens",
        "autoAcknowledged",
        "logRequests",
        "profile",
      ],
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

/** Why the adviser could not do its work (`state.ts`' `Problem`). */
export const Problem = oneOf(
  "timeout",
  "network",
  "authentication",
  "billing",
  "rate-limit",
  "server",
  "response",
  "input",
  "configuration",
  "unavailable",
  "compaction",
  "recent",
);

/** What the person is told (`state.ts`' `Told`). */
export const Told = union([
  obj({ kind: lit("hint"), after: int({ min: 1 }) }),
  obj({ kind: lit("compacted"), after: int({ min: 1 }) }),
  obj({ kind: lit("problem"), after: int({ min: 1 }), problem: Problem }),
]);

/** Where the adviser stands in a conversation, for a person who asks. */
export const Status = obj({
  /** The context's size and the model's window; `null`: not known until the next answer. */
  tokens: union([num({ min: 0 }), nul()]),
  window: union([num({ min: 0 }), nul()]),
  /** Why it would not ask now, besides the settings. */
  waiting: union([str(), nul()]),
  /** Whether a model provider here offers the judge. */
  judge: bool(),
  /** How the last answer's check ended. */
  last: union([str(), nul()]),
  /** The request log's file on the server's machine. */
  log: str(),
});
export type Status = Static<typeof Status>;

/** The adviser's advice on one conversation, on the session's worker. */
export const Advice = adviserPlugin.remote("advice", {
  version: 1,
  params: { session: SessionId, conversation: ConversationKey },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  state: {
    /** Whether the adviser looks after this conversation: not a subagent's, nor while disabled. */
    on: bool(),
    told: union([Told, nul()]),
  },
  methods: {
    status: method(obj({}), Status),
    dismiss: method(),
    /** Asks and says nothing for the next three answers. */
    snooze: method(),
  },
  // Named like the session's agent thing's, whose holders get them.
  ticks: {
    read: { gives: ["on", "told", "status"] },
    send: { gives: ["dismiss", "snooze"] },
  },
});
