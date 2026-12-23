import { count, isRow, text } from "./values.ts";

const states = [
  "disabled",
  "current",
  "checking",
  "available",
  "downloading",
  "ready",
  "restarting",
  "failed",
] as const;
export type AppUpdate = Readonly<{
  state: (typeof states)[number];
  version: string;
  percent: number | null;
}>;
export const noUpdate: AppUpdate = {
  state: "disabled",
  version: "",
  percent: null,
};

export function readUpdate(value: unknown): AppUpdate {
  const row = isRow(value) ? value : {};
  const state = states.find((item) => item === row.state);
  if (!state) return noUpdate;
  return {
    state,
    version: text(row.version),
    percent:
      typeof row.percent === "number"
        ? Math.min(100, count(row.percent))
        : null,
  };
}
