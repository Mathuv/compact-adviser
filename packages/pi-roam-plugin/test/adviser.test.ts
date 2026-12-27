// The adviser in a real session worker with a scripted model: when it compacts, and when it leaves
// the context alone.

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
  builtInPlugin,
  owner,
  TEST_MODEL_PROVIDER,
  type TestHarness,
  type TestServer,
  testHarness,
  testServer,
  thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import {
  type AssistantMessage,
  CompactionEntry,
  type Conversation,
  fauxAssistantMessage,
  fauxText,
  LiveDoc,
  type Message,
  ROOT_CONVERSATION_ID,
} from "@earendil-works/pi-roam/v1/worker";
import { AdviserKind } from "../contract.ts";
import type { SessionState } from "../state.ts";
import { Remembered } from "../worker.ts";
import { type StagedPlugin, setJudge, stagePlugin } from "./staged-plugin.ts";

type Request = { readonly messages: readonly Message[] };
type Answer = (request: Request) => AssistantMessage | Promise<AssistantMessage>;

const says = (text: string) => fauxAssistantMessage([fauxText(text)]);
const SUMMARY = "What was done, in short.";

/** Four characters a token. The model's window is 128,000 tokens: Pi compacts by itself from 78,848. */
const big = (tokens: number) => "word ".repeat((tokens * 4) / 5);

const choice = (options: readonly string[], chosen: string) => ({
  type: "choice",
  choice: chosen,
  confidence: 1,
  probabilities: Object.fromEntries(options.map((option) => [option, option === chosen ? 1 : 0])),
});
const answers = (done: string, shape = "hands_on") => ({
  done: choice(["finished", "not_finished", "unclear"], done),
  shape: choice(["hands_on", "coordinating", "unclear"], shape),
});
const FINISHED = answers("finished");
const NOT_FINISHED = answers("not_finished");

let plugin: StagedPlugin;
let t: TestServer;
let h: TestHarness;
/** How often Pi asked the model for a summary. */
let summaries: number;
/** What the judge was shown, each time it was asked. */
let judged: { userConstraints: { text: string }[]; recent: { role: string; text: string }[] }[];

/** The judge's answers from now on, one per request, the last one kept. */
function judging(...next: (() => unknown)[]) {
  setJudge((state) => {
    judged.push(state as (typeof judged)[number]);
    return (next.length > 1 ? next.shift() : next[0])?.();
  });
}

async function start() {
  summaries = 0;
  judged = [];
  judging(() => FINISHED);
  t = await testServer({ plugins: [plugin.dir, TEST_MODEL_PROVIDER] }, context);
  // The providers plugin serves the classifier models (without it the adviser's part never starts)
  // and needs the mentions plugin.
  h = await testHarness(
    t,
    { plugins: [plugin.dir, ...["providers", "mentions"].map(builtInPlugin)] },
    context,
  );
}
async function stop() {
  try {
    await h?.close(context);
  } finally {
    await t?.close(context);
  }
}

/** A person's change of the settings, waited for until the worker has it. */
async function configure(change: {
  mode?: "auto" | "off";
  minContextTokens?: number;
  contextBudgetTokens?: number;
}) {
  const things = await thingsStore(t.host, context);
  const placed = await things.placesIn(things.pi, context);
  let thing: string | undefined;
  for (const place of placed) {
    const row = await things.thing(place.thing, context);
    if (row?.kind === AdviserKind.name) thing = row.thing;
  }
  assert.ok(thing, "the settings are seeded");
  const at = { workspace: things.pi, thing: thing as never };
  await t.host.root(
    async (ctx) => {
      const settings = await ctx.get(AdviserKind.contract, at);
      assert.ok(settings.configure, "the owner may change them");
      await settings.configure(change, ctx);
    },
    context,
    { principal: await owner(t, context) },
  );
  return h.held(
    thing as never,
    ({ ref }) => {
      const now = ref as unknown as Record<string, { value: unknown }>;
      return Object.entries(change).every(([name, value]) => now[name]?.value === value);
    },
    context,
  );
}

/** Sends `text`; the agent answers `answer`, and a summary when Pi asks for one instead. */
async function ask(text: string, answer: string | Answer) {
  let answered = false;
  const step: Answer = (request) => {
    if (JSON.stringify(request.messages[0]).includes("context summarization assistant")) {
      summaries++;
      return says(SUMMARY);
    }
    assert.ok(!answered, "one answer a message");
    answered = true;
    return typeof answer === "string" ? says(answer) : answer(request);
  };
  h.respond([step, step]);
  assert.equal((await h.ask(text, context)).status, "done");
}

async function root(): Promise<Conversation> {
  const { durable } = await h.harness(context);
  const conversation = await durable.conversation(ROOT_CONVERSATION_ID, context);
  assert.ok(conversation);
  return conversation;
}
async function remembered(): Promise<SessionState | undefined> {
  const { durable } = await h.harness(context);
  return durable.snapshot(Remembered, ROOT_CONVERSATION_ID, context);
}
/** Waits until the adviser is done with the newest answer; what it remembers then. */
async function decided(): Promise<SessionState> {
  const { durable } = await h.harness(context);
  const conversation = await root();
  for (let left = 200; left > 0; left--) {
    await sleep(50);
    const state = await remembered();
    const { items } = await conversation.entries({}, 20, undefined, context);
    const answer = items.find(({ model }) => model?.[0]?.role === "assistant");
    const { tasks } = await durable.inspect(context);
    if (state && state.lastSettled === answer?.id && tasks.length === 0) return state;
  }
  throw new Error("the adviser never decided");
}
async function compactions(): Promise<number> {
  const { items } = await (await root()).entries({}, 500, undefined, context);
  return items.filter(({ kind }) => kind === CompactionEntry.kind).length;
}

const AUTO = { mode: "auto", minContextTokens: 40_000 } as const;

/** Half of what the tests judge: Pi keeps the newest 20,000 tokens, so this is what it summarizes. */
async function older() {
  await ask(big(25_000), "Read.");
}

describe("with a judge", () => {
  before(async () => {
    plugin = await stagePlugin("test");
  });
  after(() => plugin?.remove());
  beforeEach(start);
  afterEach(stop);

  it("compacts after a finished answer, once the context is above the minimum", async () => {
    await configure(AUTO);
    await older();
    assert.match((await decided()).last ?? "", /^Below the minimum/);
    assert.equal(judged.length, 0);
    await ask(`Fix the parser. ${big(25_000)}`, "The parser is fixed.");
    assert.match((await decided()).last ?? "", /^Compacted: score 1\.00/);
    assert.equal(await compactions(), 1);
    assert.equal(summaries, 1);
    assert.equal(judged.length, 1);
    // What a person typed, without the sender block Pi puts around it.
    assert.match(judged[0]?.userConstraints.at(-1)?.text ?? "", /^Fix the parser\./);
    assert.equal(judged[0]?.recent.at(-1)?.text, "The parser is fixed.");
    let next = "";
    await ask("Go on.", (request) => {
      next = JSON.stringify(request.messages);
      return says("Going on.");
    });
    assert.match(next, new RegExp(SUMMARY));
    assert.deepEqual(h.errors, []);
  });

  it("asks nothing and remembers nothing while off, as it is seeded", async () => {
    await older();
    await ask(big(25_000), "All done.");
    await sleep(500);
    assert.equal(judged.length, 0);
    assert.equal(await compactions(), 0);
    assert.equal(await remembered(), undefined);
  });

  it("leaves the context alone while the work isn't finished", async () => {
    judging(() => NOT_FINISHED);
    await configure(AUTO);
    await older();
    await ask(big(25_000), "Next I'll run the tests.");
    assert.match((await decided()).last ?? "", /^Not a checkpoint: score 0\.00/);
    assert.equal(await compactions(), 0);
  });

  it("needs a lower score the closer the context is to the budget", async () => {
    // Scores 0.50: enough only at the lowest floor, from 90% of the budget or the window.
    judging(() => answers("finished", "coordinating"));
    await configure({ ...AUTO, contextBudgetTokens: 0 });
    await older();
    await ask(big(25_000), "All done.");
    assert.match((await decided()).last ?? "", /^Not a checkpoint: score 0\.50, floor 0\.7/);
    await configure({ contextBudgetTokens: 50_000 });
    await ask("And now?", "Still done.");
    assert.equal((await decided()).last, "Compacted: score 0.50, floor 0.50");
    assert.equal(await compactions(), 1);
  });

  it("leaves it alone when the judge fails, and waits before it asks again", async () => {
    judging(() => "nonsense");
    await configure(AUTO);
    await older();
    await ask(big(25_000), "All done.");
    const failed = await decided();
    assert.equal(failed.last, "The judge failed: response");
    assert.equal(failed.failures, 1);
    await ask("And now?", "Still done.");
    assert.equal((await decided()).last, "TypeSafe backoff");
    assert.equal(judged.length, 1);
    assert.equal(await compactions(), 0);
  });

  it("leaves it alone when the person writes while it is judged", async () => {
    const first = Promise.withResolvers<unknown>();
    judging(
      () => first.promise,
      () => NOT_FINISHED,
    );
    await configure(AUTO);
    await older();
    await decided();
    await ask(big(25_000), "All done.");
    while (judged.length === 0) await sleep(20);
    await ask("One more thing.", () => {
      first.resolve(FINISHED);
      return says("Looking into it.");
    });
    const state = await decided();
    assert.equal(state.completed, 3);
    assert.equal(judged.length, 2);
    assert.equal(await compactions(), 0);
  });

  it("says so when all of the context is too recent to compact", async () => {
    await configure(AUTO);
    await ask(big(50_000), "All done.");
    const state = await decided();
    assert.equal(state.last, "Nothing to compact");
    assert.ok(state.retryAfter > Date.now());
    assert.equal(await compactions(), 0);
  });

  it("waits after a compaction, then compacts again in the same session", async () => {
    await configure(AUTO);
    await older();
    await decided();
    await ask(big(25_000), "First piece done.");
    assert.match((await decided()).last ?? "", /^Compacted/);
    await ask(big(18_000), "Read.");
    const first = await decided();
    assert.equal(first.completed, 1);
    assert.match(first.last ?? "", /^Waiting for 20k new tokens/);
    await ask(big(11_000), "Read.");
    assert.match((await decided()).last ?? "", /^Waiting for 20k new tokens/);
    await ask(big(11_000), "Second piece done.");
    assert.match((await decided()).last ?? "", /^Compacted/);
    assert.equal(await compactions(), 2);
  });

  it("judges after a restart what it was judging before it", async () => {
    const first = Promise.withResolvers<unknown>();
    judging(
      () => first.promise,
      () => FINISHED,
    );
    await configure(AUTO);
    await older();
    await decided();
    await ask(big(25_000), "All done.");
    while (judged.length === 0) await sleep(20);
    h.respond([() => says(SUMMARY)]);
    const restarted = h.restart(context);
    // The request is cancelled as the worker stops: no failure to wait after.
    setTimeout(() => first.reject(new Error("cancelled")), 200);
    await restarted;
    assert.match((await decided()).last ?? "", /^Compacted/);
    assert.equal((await remembered())?.completed, 2);
    assert.equal(await compactions(), 1);
  });

  it("leaves a subagent's conversation alone", async () => {
    await configure(AUTO);
    const { durable } = await h.harness(context);
    const { model } = await (await root()).agent(context);
    assert.ok(model);
    h.respond([
      async () => {
        // The child is owned by the run, as a subagent is owned by a task of its session.
        const live = await durable.snapshot(LiveDoc, ROOT_CONVERSATION_ID, context);
        assert.ok(live?.run);
        const child = await durable.createConversation(
          { ownership: { kind: "task", taskId: live.run.taskId }, agent: { model } },
          context,
        );
        const work = await child.submit({ type: "input", content: big(50_000) }, context);
        assert.equal((await work.wait(context)).status, "done");
        await sleep(500);
        assert.equal(await durable.snapshot(Remembered, child.id, context), undefined);
        return says("It is done.");
      },
      says("Report."),
    ]);
    assert.equal((await h.ask("Have it done.", context)).status, "done");
    await decided();
    assert.equal(judged.length, 0);
  });

  it("can't be switched on by an agent", async () => {
    const { ref } = await configure({ minContextTokens: 50_000 });
    assert.ok(ref.granted.has("use"));
    assert.ok(!ref.granted.has("edit"));
  });
});

describe("without a model provider that offers Jev", () => {
  before(async () => {
    plugin = await stagePlugin("none");
    await start();
  });
  after(async () => {
    await stop();
    await plugin?.remove();
  });

  it("leaves the context alone", async () => {
    await configure(AUTO);
    await older();
    await ask(big(25_000), "All done.");
    assert.equal((await decided()).last, "No model provider offers jev-latest");
    assert.equal(await compactions(), 0);
  });
});
