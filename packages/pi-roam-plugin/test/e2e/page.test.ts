// The adviser as people see it: a page of a real browser on a real server, whose sessions' workers
// are processes of their own. It needs Chrome or Chromium (`CHROMIUM_BIN` names one it can't find).

import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import {
  type Context,
  BACKGROUND_CONTEXT as context,
  idOf,
  type SessionId,
  sessionOf,
  ThingsList,
  until,
  uuidv7,
  Workspace,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
  AgentConversation,
  AgentKind,
  SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
  ids,
  type OpenedPage,
  openPage,
  owner,
  type PagePerson,
  person,
  TEST_MODEL_PROVIDER,
  type TestServer,
  testModelProvider,
  thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { Advice } from "../../contract.ts";
import { type StagedPlugin, stagePlugin } from "../staged-plugin.ts";

const DESKTOP = { width: 1280, height: 900, phone: false };
const HINT = "[data-compact-adviser=hint]";
const LONG = "word ".repeat(20_000);

let plugin: StagedPlugin;
let page: OpenedPage | undefined;

async function open(as: PagePerson | ((server: TestServer, ctx: Context) => Promise<PagePerson>)) {
  const plugins = [plugin.dir, TEST_MODEL_PROVIDER];
  page = await openPage({ plugins, as, viewport: DESKTOP }, context);
  return page;
}
const shown = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
const says = (text: string) => `document.body.innerText.includes(${JSON.stringify(text)})`;

/** A session of the owner's on a scripted model, whose agent is done: the owner has a hint there. */
async function finishedSession(
  server: TestServer,
): Promise<{ session: SessionId; address: string }> {
  const by = await owner(server, context);
  const { pi } = await thingsStore(server.host, context);
  const script = ["Read.", "The parser is fixed.", "In short: fixed."];
  const provider = await testModelProvider(server, { workspace: pi, by, script }, context);
  const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
  const session = await server.host.root(async (ctx) => {
    const { workspace } = await makeWorkspace(
      await ctx.get(Things, {}),
      SessionWorkspace,
      {
        workspace: pi,
        name: "Parser",
        input: { model },
        by: { kind: "person", person: by.person },
      },
      ctx,
    );
    return sessionOf(workspace);
  }, context);
  await server.host.root(
    async (ctx) => {
      const at = { workspace: session, kind: AgentKind.name, from: "" } as const;
      const { list } = await ctx.get(ThingsList, at);
      const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
      const thing = row && idOf(AgentKind, row);
      assert.ok(thing);
      const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
      const conversation = await until(agent.main, (key) => key !== null, ctx);
      assert.ok(conversation);
      const send = withTicks(await ctx.get(AgentConversation, { session, conversation }), "send");
      for (const text of [`Read the parser. ${LONG}`, `Fix it. ${LONG}`]) {
        const parts = [text];
        await send?.submit({ parts, whenBusy: "followUp", requestId: uuidv7() }, ctx);
      }
      const advice = withTicks(await ctx.get(Advice, { session, conversation }), "read");
      assert.ok(advice);
      await until(advice.told, (told) => told?.kind === "hint", ctx);
    },
    context,
    { principal: by },
  );
  return { session, address: `/w/${pi}/${session}` };
}

describe("on the page", () => {
  before(async () => {
    plugin = await stagePlugin("finished");
  });
  after(() => plugin?.remove());
  afterEach(async () => {
    await page?.close(context);
    page = undefined;
  });

  it("tells the person at a finished answer, who compacts with one press", async () => {
    const at = await open(owner);
    const { address } = await finishedSession(at.server);
    await at.open(address);
    await at.browser.wait(shown(HINT));
    assert.match(await at.browser.text(HINT), /work appears completed or recorded/);
    await at.browser.click(`${HINT} button`);
    await at.browser.wait(says("Context compacted"));
    assert.equal(await at.browser.evaluate(shown("[data-compact-adviser]")), false);
    assert.deepEqual(at.browser.errors, []);
  });

  it("tells it only to a person who may compact", async () => {
    const at = await open(async (server, ctx) => {
      const { pi } = await thingsStore(server.host, ctx);
      return person(server, { name: "Ann", in: [pi], role: "participant" }, ctx);
    });
    const { session, address } = await finishedSession(at.server);
    await at.open(address);
    await at.browser.wait(`${says("The parser is fixed.")} && ${shown("[role=textbox]")}`);
    assert.equal(await at.browser.evaluate(shown(HINT)), false);
    // Live, as soon as she may.
    await at.server.host.root(
      async (ctx) => {
        const share = withTicks(await ctx.get(Workspace, { workspace: session }), "share");
        const party = { kind: "person", person: at.as.person } as const;
        await share?.setRole({ party, role: "editor" }, ctx);
      },
      context,
      { principal: await owner(at.server, context) },
    );
    await at.browser.wait(shown(HINT));
  });

  it("asks before it first compacts by itself, and takes a size a person types", async () => {
    const { server, browser, open: show } = await open(owner);
    const { pi } = await thingsStore(server.host, context);
    const mode = (now: string) => `[data-compact-adviser-mode=${now}]`;
    const pick = async (row: string, option: string) => {
      await browser.click(`${row} [role=combobox]`);
      await browser.wait(`${options(option)} !== undefined`);
      await browser.evaluate(`${options(option)}.click()`);
    };
    const options = (name: string) =>
      `[...document.querySelectorAll("[role=option]")].find((each) => each.innerText.startsWith(${JSON.stringify(name)}))`;
    const row = `[...document.querySelectorAll("button")].find((each) => each.innerText.trim() === "Compact adviser")`;

    await show(`/w/${pi}/-/~settings`);
    await browser.wait(`${row} !== undefined`);
    await browser.evaluate(`${row}.click()`);
    await browser.wait(shown(mode("hint")));
    await pick(mode("hint"), "Automatic");
    await browser.wait(shown("[data-compact-adviser-confirm]"));
    assert.ok(await browser.evaluate(shown(mode("hint"))), "nothing changed yet");
    const act = `[...document.querySelectorAll("[data-compact-adviser-confirm] button")].at(-1)`;
    await browser.evaluate(`${act}.click()`);
    await browser.wait(shown(mode("auto")));

    await pick("[data-compact-adviser-minimum]", "Another size");
    await browser.type(
      "input[data-compact-adviser-size], [data-compact-adviser-size] input",
      "60k",
    );
    await browser.enter();
    await browser.wait(shown('[data-compact-adviser-minimum="60000"]'));
    assert.deepEqual(browser.errors, []);
  });
});
