// The texts people read.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { adviserPlugin } from "./plugin.ts";

const tokens = (count: number) => `${formatNumber(count)} tokens`;

export const messages = adviserPlugin.messages({
  en: {
    kindTitle: "Compact adviser",
    tickRead: "See the compact adviser's settings",
    tickUse: "Be advised by the compact adviser",
    tickEdit: "Change the compact adviser's settings",

    // The settings, on their page and in the command menu.
    mode: "Mode",
    hint: "Hints only",
    auto: "Automatic (experimental)",
    off: "Off",
    minimum: "Minimum context",
    budget: "Context budget",
    sizesLine:
      "Below the minimum nothing is judged. The closer the context gets to the budget, the less sure the adviser has to be that the work is finished.",
    noBudget: "The model's whole window",
    tokens,
    otherSize: "Another size…",
    otherLabel: "Size in tokens, then Enter",
    otherInvalid: "Enter a whole number of tokens, for example 60000.",
    log: "Log TypeSafe requests",
    logLine: "In a file beside the session's data",
    logOn: "On",
    logOff: "Off",
    profile: "Judge profile",
    profileLine:
      "A judge profile is JSON that changes the judge's questions or thresholds. Enter saves it; empty is as shipped.",
    profileInvalid: "That is not a valid version-1 judge profile.",
    consent:
      "Unless the mode is Off, recent parts of each conversation are sent to TypeSafe to judge whether the work is finished. It uses your TypeSafe model provider; without one, nothing happens.",
    autoTitle: "Compact automatically?",
    autoText:
      "This applies to every session on this Pi. Compaction is lossy, and the timing is not proven. It acts only when a piece of work looks finished; nothing is compacted now.",
    autoAct: "Turn on automatic compaction",
    autoUnconfirmed: "Automatic compaction has to be confirmed first.",

    // The advice under a session's composer.
    hinted: "Compact adviser: work appears completed or recorded. Compact to save tokens.",
    compactedNow: "Compact adviser: compacted, as the work appeared completed or recorded.",
    compact: "Compact",
    snooze: "Snooze",
    dismiss: "Dismiss",

    // The command menu.
    command: "Compact adviser…",
    commandSnooze: "Snooze compact adviser",
    commandStatus: "Compact adviser status",
    hereTitle: "This conversation",
    everywhereTitle: "Settings, for all sessions",
    minimumPick: "Minimum context: pick a size or type one in tokens",
    budgetPick: "Context budget: pick a size or type one in tokens",
    shipped: "As shipped",
    errorText: (error: string) => error,
    snoozeLong: "Snooze for the next 3 answers",
    dismissLong: "Dismiss the message",
    status: "Status",
    context: "Context",
    contextUnknown: "Known after the next answer",
    contextOf: (count: number, percent: number, of: "budget" | "window") =>
      `${tokens(count)}, ${percent}% of the ${of === "budget" ? "budget" : "model's window"}`,
    floor: "Score needed now",
    judge: "Judge",
    judgeReady: "Offered by a model provider here",
    judgeMissing: "No TypeSafe model provider here",
    waiting: "Cooldown",
    waitingNone: "None",
    last: "Last check",
    lastNone: "None yet",
    logFile: "Request log",
    minimumTooLarge: "The minimum is at or above the model's window, so nothing is ever judged.",

    // What went wrong; the context is always left as it was.
    problem_timeout: "Compact adviser: TypeSafe didn't answer in time. It will ask again later.",
    problem_network: "Compact adviser: TypeSafe couldn't be reached. It will ask again later.",
    problem_authentication:
      "Compact adviser: TypeSafe rejected the API key. Check your TypeSafe model provider.",
    problem_billing: "Compact adviser: TypeSafe requires payment. Check your TypeSafe credits.",
    problem_ratelimit: "Compact adviser: TypeSafe limited the requests. It will ask again later.",
    problem_server: "Compact adviser: TypeSafe had an error. It will ask again later.",
    problem_response:
      "Compact adviser: TypeSafe's reply was not a usable judgment. It will ask again later.",
    problem_input: "Compact adviser: this conversation is too large to send to TypeSafe.",
    problem_configuration: "Compact adviser: the TypeSafe address is not valid.",
    problem_unavailable: "Compact adviser: no usable judgment. It will ask again later.",
    problem_compaction: "Compact adviser: the compaction failed or was cancelled.",
    problem_recent:
      "Compact adviser: not compacted, as this session keeps fewer than 20,000 recent tokens.",
  },
});
