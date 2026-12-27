// The context sizes offered, and one a person types.

export const MINIMUMS: readonly number[] = [40_000, 100_000, 150_000, 200_000, 300_000, 400_000];
/** 0: no budget, the model's window. */
export const BUDGETS: readonly number[] = [0, 100_000, 150_000, 200_000, 300_000, 400_000];

/** `presets` in order, with `value` among them. */
export function offered(presets: readonly number[], value: number): readonly number[] {
  return presets.includes(value) ? presets : [...presets, value].sort((a, b) => a - b);
}

/** The size `text` says: whole tokens, digits grouped as people do ("60,000"), or thousands ("60k"). */
export function parseSize(text: string): number | undefined {
  const found = /^(\d+|\d{1,3}(?:[,._\s]\d{3})+)(k?)$/i.exec(text.trim());
  if (found === null) return undefined;
  const count = Number((found[1] ?? "").replace(/[,._\s]/g, "")) * (found[2] === "" ? 1 : 1000);
  return Number.isSafeInteger(count) && count > 0 ? count : undefined;
}
