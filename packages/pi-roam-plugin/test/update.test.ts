// A Pi that ran the plugin before it had hints keeps what a person set there. Every change to what
// the plugin stores needs a test like this: Pi refuses a store whose shape changed by itself.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import {
  owner,
  type TestServer,
  testServer,
  thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { AdviserKind } from "../contract.ts";
import { FirstKind } from "./first-stored.ts";
import { type StagedPlugin, stageFirstStored } from "./staged-plugin.ts";

let plugin: StagedPlugin & { update(): Promise<void> };
let t: TestServer;

before(async () => {
  plugin = await stageFirstStored();
  t = await testServer({ plugins: [plugin.dir] }, context);
});
after(async () => {
  try {
    await t?.close(context);
  } finally {
    await plugin?.remove();
  }
});

/** Where the settings are. */
async function place() {
  const things = await thingsStore(t.host, context);
  for (const { thing } of await things.placesIn(things.pi, context)) {
    const row = await things.thing(thing, context);
    if (row?.kind === AdviserKind.name) return { workspace: things.pi, thing: row.thing as never };
  }
  throw new Error("the settings are not seeded");
}

it("keeps automatic compaction and its sizes, and takes a hint from then on", async () => {
  const as = { principal: await owner(t, context) };
  const at = await place();
  await t.host.root(
    async (ctx) => {
      const settings = await ctx.get(FirstKind.contract, at);
      const sizes = { minContextTokens: 100_000, contextBudgetTokens: 150_000 };
      await settings.configure?.({ mode: "auto", ...sizes }, ctx);
    },
    context,
    as,
  );

  await plugin.update();
  const { record } = await t.apply(context);
  const failed = record.steps.flatMap(({ hosts }) =>
    hosts.flatMap((host) => ("failed" in host ? host.failed : [])),
  );
  assert.deepEqual(failed, []);
  assert.deepEqual(t.errors, []);
  assert.deepEqual(await place(), at);

  await t.host.root(
    async (ctx) => {
      const settings = await ctx.get(AdviserKind.contract, at);
      assert.equal(settings.mode?.value, "auto");
      assert.equal(settings.minContextTokens?.value, 100_000);
      assert.equal(settings.contextBudgetTokens?.value, 150_000);
      // The person who switched it on then has confirmed it.
      assert.equal(settings.autoAcknowledged?.value, true);
      await settings.configure?.({ mode: "hint" }, ctx);
      assert.ok(settings.mode);
      await until(settings.mode, (mode) => mode === "hint", ctx);
      assert.equal(settings.minContextTokens?.value, 100_000);
    },
    context,
    as,
  );
});
