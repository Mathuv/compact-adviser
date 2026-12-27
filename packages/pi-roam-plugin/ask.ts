// Jev's judgment through the session's own model provider: Pi Roam's model layer sends the request,
// with the credential of the person's provider, so this plugin holds no endpoint and no key.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { JsonObject, Models, Usage } from "@earendil-works/pi-roam/v1/worker";
import type { TypedModelAccess } from "@earendil-works/pi-roam/v1/worker/providers";
import {
  JudgeError,
  type JudgeErrorKind,
  type Judgment,
  parseJudgment,
  QUESTIONS,
  requestBody,
} from "./judge.ts";
import { JUDGE_MODEL } from "./judge-model.ts";
import type { JudgeProfile } from "./profile.ts";

/** Longer than the other hosts': nobody waits for it, and it includes asking Pi for the credential. */
const JUDGE_TIMEOUT_MS = 10_000;

export type Judged = {
  readonly judgment: Judgment;
  /** What asking cost, by the name the conversation's usage lists it under. */
  readonly spent: { readonly model: string; readonly usage: Usage } | undefined;
};

type Offer = { readonly provider: Parameters<TypedModelAccess["model"]>[0]; readonly id: Id };
type Id = Parameters<TypedModelAccess["model"]>[1];

/** The first provider here that offers the judge; `undefined` when none does. */
export async function findJudge(
  typed: TypedModelAccess | undefined,
  context: Context,
): Promise<Offer | undefined> {
  const offers = (await typed?.list("classifier", undefined, context)) ?? [];
  for (const { provider, models } of offers) {
    const id = models.find(({ model }) => model === JUDGE_MODEL)?.model;
    if (id !== undefined) return { provider, id };
  }
  return undefined;
}

/** The judgment of `state` by `offer`'s model; throws a `JudgeError`. */
export async function askJudge(
  state: JsonObject,
  profile: JudgeProfile | undefined,
  { provider, id }: Offer,
  typed: TypedModelAccess,
  { models, signal }: { readonly models: Models; readonly signal: AbortSignal },
  context: Context,
): Promise<Judged> {
  // Refuses a state too large to send, on every host alike.
  requestBody(state, profile);
  const model = await typed.model(provider, id, "classifier", context);
  const questions = { ...(profile?.questions ?? QUESTIONS) };
  const timeout = AbortSignal.timeout(JUDGE_TIMEOUT_MS);
  /** The HTTP status of the newest reply; a retry replaces it. */
  let status: number | undefined;
  const result = await models.classify(
    model,
    { state, questions },
    {
      signal: AbortSignal.any([signal, timeout]),
      onResponse: (response) => {
        status = response.status;
      },
    },
  );
  if (result.stopReason !== "stop")
    throw new JudgeError(timeout.aborted ? "timeout" : failureOf(status));
  const { usage } = result;
  return {
    judgment: parseJudgment({
      model: result.model,
      answers: result.answers,
      usage: { input_tokens: usage?.input ?? 0, output_tokens: usage?.output ?? 0 },
    }),
    spent: usage && { model: `${provider}/${id}`, usage },
  };
}

/** Why a request failed whose last reply had `status` (none: no reply came), as the other hosts say it. */
export function failureOf(status: number | undefined): JudgeErrorKind {
  if (status === undefined) return "network";
  if (status >= 200 && status < 300) return "response";
  if (status === 401 || status === 403) return "authentication";
  if (status === 402) return "billing";
  return status === 429 ? "rate-limit" : "server";
}
