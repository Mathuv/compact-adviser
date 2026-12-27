// What the adviser remembers of one conversation between its judgments, the Pi extension's session
// entries as one record beside the conversation (`worker.ts` stores it).
//
// `cooldownReason` must gate identically on every host; packages/pi-extension/test/lockstep.test.ts
// asserts that.

export type SessionState = {
  /** The compaction the context starts with, if any: these counts are since then. */
  compactionId: number | null;
  /** The first known context size after it. */
  baseline: number | null;
  /** Answered runs since it. */
  completed: number;
  /** The answer counted last, so a task run again does not count it twice. */
  lastSettled: number | null;
  snoozeUntil: number;
  retryAfter: number;
  failures: number;
  /** How the last judgment ended, for a person asking why nothing happened. */
  last: string | null;
};

export function initialState(compaction: number | null): SessionState {
  return {
    compactionId: compaction,
    baseline: null,
    completed: 0,
    lastSettled: null,
    snoozeUntil: 0,
    retryAfter: 0,
    failures: 0,
    last: null,
  };
}

/** `state` once the run that gave `answer` ended with `tokens` in context, counted once per answer. */
export function settled(
  state: SessionState,
  { compaction, answer, tokens }: { compaction: number | null; answer: number; tokens: number },
): SessionState {
  const from = state.compactionId === compaction ? state : initialState(compaction);
  if (from.lastSettled === answer) return from;
  return {
    ...from,
    lastSettled: answer,
    completed: from.completed + 1,
    baseline: from.compactionId !== null && from.baseline === null ? tokens : from.baseline,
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
