// The texts people read.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { adviserPlugin } from "./plugin.ts";

export const messages = adviserPlugin.messages({
  en: {
    kindTitle: "Compact adviser",
    tickRead: "See the compact adviser's settings",
    tickUse: "Be compacted by the compact adviser",
    tickEdit: "Change the compact adviser's settings",
    auto: "Compact automatically",
    autoLine:
      "When an agent has finished a piece of work and its context is large enough, its session is compacted.",
    minimum: "From a context of",
    budget: "Context budget",
    budgetLine:
      "The closer the context gets to this size, the less sure the adviser has to be that the work is finished.",
    noBudget: "The model's whole window",
    tokens: (count: number) => `${formatNumber(count)} tokens`,
    consent:
      "While this is on, recent parts of each conversation are sent to TypeSafe to judge whether the work is finished. It uses your TypeSafe model provider; without one, nothing happens.",
  },
});
