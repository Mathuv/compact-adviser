// The adviser's small rules, each on its own.

import assert from "node:assert/strict";
import { test } from "node:test";
import { failureOf } from "../ask.ts";
import { offered, parseSize } from "../sizes.ts";
import { failed, initialState, settled, snoozed, troubled } from "../state.ts";
import { keptTokens } from "../task.ts";

test("a failed request is named by its last reply, as on the other hosts", () => {
  const kinds = [undefined, 200, 401, 403, 402, 429, 404, 500, 529].map(failureOf);
  assert.deepEqual(kinds, [
    "network",
    "response",
    "authentication",
    "authentication",
    "billing",
    "rate-limit",
    "server",
    "server",
    "server",
  ]);
});

test("the recent tokens kept: a model's own value first, the conversation's before the run's", () => {
  const model = { provider: "p", modelId: "m" };
  const of = (tokens: number) => ({ keepRecentTokens: tokens });
  const forModel = (tokens: number) => ({ modelOverrides: { "p/m": of(tokens) } });
  assert.equal(keptTokens(model, undefined, undefined), 20_000);
  assert.equal(keptTokens(model, undefined, of(4)), 4);
  assert.equal(keptTokens(model, of(3), of(4)), 3);
  assert.equal(keptTokens(model, of(3), { ...of(4), ...forModel(2) }), 2);
  assert.equal(keptTokens(model, { ...of(3), ...forModel(1) }, forModel(2)), 1);
  assert.equal(keptTokens(undefined, forModel(1), of(4)), 4);
});

test("another model starts the count of new tokens again", () => {
  const first = { compaction: 7, tokens: 30_000, model: "p/a", window: 200_000 };
  const one = settled(initialState(7), { ...first, answer: 8 });
  assert.equal(one.baseline, 30_000);
  const same = settled(one, { ...first, answer: 9, tokens: 45_000 });
  assert.equal(same.baseline, 30_000);
  const other = settled(same, { ...first, answer: 10, tokens: 60_000, model: "p/b" });
  assert.deepEqual([other.baseline, other.completed, other.model], [60_000, 3, "p/b"]);
  // An answer counted already is not counted again.
  assert.equal(settled(other, { ...first, answer: 10 }), other);
  assert.equal(settled(other, { ...first, compaction: 11, answer: 12 }).completed, 1);
});

test("a problem is told once in a row, and a snooze lasts three answers", () => {
  const state = initialState(null);
  const once = troubled(failed(state, 0), "timeout", 5);
  assert.deepEqual(once.told, { kind: "problem", after: 5, problem: "timeout" });
  assert.equal(troubled({ ...once, told: null }, "timeout", 6).told, null);
  assert.equal(troubled(once, "network", 6).told?.after, 6);
  assert.deepEqual([snoozed(once).snoozeUntil, snoozed(once).told], [4, null]);
});

test("a typed size", () => {
  const sizes = ["60000", " 60,000 ", "60 000", "60k"];
  assert.deepEqual(sizes.map(parseSize), [60_000, 60_000, 60_000, 60_000]);
  assert.equal(parseSize("1,200K"), 1_200_000);
  for (const none of ["0", "", "a lot", "-5", "6e4", "1.5", "1.5k", "60,00"])
    assert.equal(parseSize(none), undefined, none);
  assert.deepEqual(offered([1, 3], 2), [1, 2, 3]);
  assert.deepEqual(offered([1, 3], 3), [1, 3]);
});
