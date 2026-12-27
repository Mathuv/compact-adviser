// What the adviser remembers of one conversation between its judgments, the Pi extension's session
// entries as one record beside the conversation (`worker.ts` stores it).
//
// `cooldownReason` must gate identically on every host; packages/pi-extension/test/lockstep.test.ts
// asserts that.

import type { JudgeErrorKind } from "./judge.ts";

/** Why the adviser could not do its work: a judge's error, or its compaction's. */
export type Problem = JudgeErrorKind | "unavailable" | "compaction" | "recent";

/**
 * What the person is told, while entry `after` is still the newest thing in the context: that this
 * is a good moment to compact, that the adviser compacted, or what went wrong.
 */
export type Told =
  | { kind: "hint"; after: number }
  | { kind: "compacted"; after: number }
  | { kind: "problem"; after: number; problem: Problem };

export type SessionState = {
  /** The compaction the context starts with, if any: these counts are since then. */
  compactionId: number | null;
  /** The first known context size after it, on this model. */
  baseline: number | null;
  /** Answered runs since it. */
  completed: number;
  /** The answer counted last, so a task run again does not count it twice. */
  lastSettled: number | null;
  /** The checkpoint hinted at last, never hinted at twice (`snapshot`'s key). */
  lastHintKey: string | null;
  snoozeUntil: number;
  retryAfter: number;
  failures: number;
  /** The model of the answer counted last, and its context window. */
  model: string | null;
  window: number | null;
  /** What the person is told now, and the problem told last, which is not told again in a row. */
  told: Told | null;
  toldProblem: string | null;
  /** How the last judgment ended, for a person asking why nothing happened. */
  last: string | null;
};

export function initialState(compaction: number | null): SessionState {
  return {
    compactionId: compaction,
    baseline: null,
    completed: 0,
    lastSettled: null,
    lastHintKey: null,
    snoozeUntil: 0,
    retryAfter: 0,
    failures: 0,
    model: null,
    window: null,
    told: null,
    toldProblem: null,
    last: null,
  };
}

/** One answered run, as the counts see it. */
export type Answered = {
  readonly compaction: number | null;
  readonly answer: number;
  readonly tokens: number;
  readonly model?: string | null;
  readonly window?: number | null;
};

/** `state` once the run that gave `answer` ended with `tokens` in context, counted once per answer. */
export function settled(
  state: SessionState,
  { compaction, answer, tokens, model = null, window = null }: Answered,
): SessionState {
  const from = state.compactionId === compaction ? state : initialState(compaction);
  if (from.lastSettled === answer) return from;
  // Another model counts tokens its own way: what came before is no measure of what is new.
  const switched = from.model !== null && model !== null && from.model !== model;
  const known = switched ? null : from.baseline;
  return {
    ...from,
    lastSettled: answer,
    completed: from.completed + 1,
    baseline: from.compactionId !== null && known === null ? tokens : known,
    model: model ?? from.model,
    window: window ?? from.window,
    told: null,
  };
}

export function cooldownReason(
  state: Pick<
    SessionState,
    "compactionId" | "baseline" | "completed" | "snoozeUntil" | "retryAfter"
  >,
  tokens: number,
  now: number,
): string | undefined {
  if (now < state.retryAfter) return "TypeSafe backoff";
  if (state.completed < state.snoozeUntil) return "Snoozed";
  if (
    state.compactionId !== null &&
    (state.baseline === null || tokens - state.baseline < 20000 || state.completed < 3)
  )
    return "Waiting for 20k new tokens and 3 completed exchanges after compaction";
  return undefined;
}

/** `state` after a judgment that failed: the next waits longer each time, at most five minutes. */
export function failed(state: SessionState, now: number): SessionState {
  const failures = Math.min(state.failures + 1, 6);
  return { ...state, failures, retryAfter: now + Math.min(300000, 5000 * 2 ** failures) };
}

/** `state` with `problem` told at entry `after`, unless it was the last one told: once is enough. */
export function troubled(state: SessionState, problem: Problem, after: number): SessionState {
  if (state.toldProblem === problem) return state;
  return { ...state, toldProblem: problem, told: { kind: "problem", after, problem } };
}

/** `state` snoozed: the next three answers are neither judged nor hinted at. */
export function snoozed(state: SessionState): SessionState {
  return { ...state, snoozeUntil: state.completed + 4, told: null };
}
