// The plugin as a test server loads it: a copy without `node_modules`. Pi Roam 1.12.0's plugin
// build refuses its own contract files (`/v1/worker/harness`) when they lie in the tested
// repository's `node_modules`, where npm installs them. A running Pi has them elsewhere.
//
// The test kit's classifier has another name than Jev and leaves out the options it did not choose,
// which the adviser refuses. So the copy asks that classifier, then takes what the test judges.

import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const LEFT_OUT = new Set(["node_modules", "test"]);

export type StagedPlugin = { readonly dir: string; remove(): Promise<void> };

/** One text of a file of the copy replaced by another. */
type Change = { readonly file: string; readonly from: string; readonly to: string };

const TEST_JUDGE: readonly Change[] = [
  { file: "judge-model.ts", from: '"jev-latest"', to: '"faux-classifier"' },
  {
    file: "ask.ts",
    from: "answers: result.answers",
    to: "answers: await (globalThis as any).judgeOfTest(state, questions)",
  },
];

const pick = (chosen: string, ...others: string[]) => ({
  type: "choice",
  choice: chosen,
  confidence: 1,
  probabilities: { [chosen]: 1, ...Object.fromEntries(others.map((other) => [other, 0])) },
});
/** For a worker in a process of its own, which no test can reach: every answer is finished work. */
const FINISHED: readonly Change[] = TEST_JUDGE.map((change) =>
  change.file === "ask.ts"
    ? {
        ...change,
        to: `answers: ${JSON.stringify({
          done: pick("finished", "not_finished", "unclear"),
          shape: pick("hands_on", "coordinating", "unclear"),
        })}`,
      }
    : change,
);

/** Answers the adviser's two `questions` about `state` in place of the classifier. */
export type JudgeOfTest = (state: unknown, questions: unknown) => unknown;

/** What the staged plugin's judge answers from now on: a test's worker runs in the test's process. */
export function setJudge(judge: JudgeOfTest): void {
  (globalThis as { judgeOfTest?: JudgeOfTest }).judgeOfTest = judge;
}

/**
 * `judge`: `test` asks `setJudge`'s, `finished` finds every answer finished, and `none` is the
 * plugin as it is, asking for Jev, which the test's model provider lacks.
 */
export async function stagePlugin(judge: "test" | "finished" | "none"): Promise<StagedPlugin> {
  const root = await mkdtemp(join(tmpdir(), "compact-adviser-"));
  const dir = join(root, "compact-adviser");
  await cp(PACKAGE, dir, { recursive: true, filter: (path) => !LEFT_OUT.has(basename(path)) });
  await change(dir, { test: TEST_JUDGE, finished: FINISHED, none: [] }[judge]);
  return { dir, remove: () => rm(root, { recursive: true, force: true }) };
}

/**
 * The plugin as it first stored its settings (`first-stored.ts`), its server alone. `update` puts
 * today's files in its place, as a person's `git pull` does.
 */
export async function stageFirstStored(): Promise<StagedPlugin & { update(): Promise<void> }> {
  const plugin = await stagePlugin("none");
  for (const file of ["web.tsx", "worker.ts"]) await rm(join(plugin.dir, file));
  const first = await readFile(join(PACKAGE, "test/first-stored.ts"), "utf8");
  await writeFile(join(plugin.dir, "server.ts"), first.replaceAll('from "../', 'from "./'));
  return {
    ...plugin,
    update: async () => {
      for (const file of ["server.ts", "web.tsx", "worker.ts"])
        await cp(join(PACKAGE, file), join(plugin.dir, file));
    },
  };
}

async function change(dir: string, changes: readonly Change[]): Promise<void> {
  for (const { file, from, to } of changes) {
    const path = join(dir, file);
    const text = await readFile(path, "utf8");
    if (!text.includes(from)) throw new Error(`${file} has no ${from}`);
    await writeFile(path, text.replace(from, to));
  }
}
