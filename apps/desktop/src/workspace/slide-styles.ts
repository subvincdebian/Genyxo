import { headingWeights, type SlideStyle } from "@genyxo/contracts/slides-core";
import { isRow, rows, text } from "./values.ts";

const KEY = "genyxo.desktop.slide-styles.v1";
const MAX = 24;
export type SavedStyle = Readonly<{ name: string; style: SlideStyle }>;

const colour = (value: unknown) =>
  typeof value === "string" && /^#[\da-f]{6}$/.test(value) ? value : null;

export function readStyles(value: unknown): readonly SavedStyle[] {
  return rows(value, (row) => {
    const own = isRow(row.style) ? row.style : {};
    const [background, ink, accent] = [own.background, own.ink, own.accent].map(
      colour,
    );
    const weight = headingWeights.find((item) => item === own.weight);
    const name = text(row.name).trim().slice(0, 40);
    return background && ink && accent && weight && name
      ? { name, style: { background, ink, accent, weight } }
      : null;
  }).slice(0, MAX);
}

export function savedStyles(): readonly SavedStyle[] {
  try {
    return readStyles(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export function keepStyles(styles: readonly SavedStyle[]) {
  localStorage.setItem(KEY, JSON.stringify(styles.slice(0, MAX)));
}
