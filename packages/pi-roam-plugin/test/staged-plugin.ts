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
    file: "worker.ts",
    from: "answers: result.answers",
    to: "answers: await (globalThis as any).judgeOfTest(state)",
  },
];

/** Answers the adviser's two questions about `state` in place of the classifier. */
export type JudgeOfTest = (state: unknown) => unknown;

/** What the staged plugin's judge answers from now on: a test's worker runs in the test's process. */
export function setJudge(judge: JudgeOfTest): void {
  (globalThis as { judgeOfTest?: JudgeOfTest }).judgeOfTest = judge;
}

/** `judge: "none"`: the plugin as it is, asking for Jev, which the test's model provider lacks. */
export async function stagePlugin(judge: "test" | "none"): Promise<StagedPlugin> {
  const root = await mkdtemp(join(tmpdir(), "compact-adviser-"));
  const dir = join(root, "compact-adviser");
  await cp(PACKAGE, dir, { recursive: true, filter: (path) => !LEFT_OUT.has(basename(path)) });
  for (const { file, from, to } of judge === "test" ? TEST_JUDGE : []) {
    const path = join(dir, file);
    const text = await readFile(path, "utf8");
    if (!text.includes(from)) throw new Error(`${file} has no ${from}`);
    await writeFile(path, text.replace(from, to));
  }
  return { dir, remove: () => rm(root, { recursive: true, force: true }) };
}
