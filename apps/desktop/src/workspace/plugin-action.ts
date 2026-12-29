import { isRow, rows, text } from "./values.ts";

export type PluginActionStatus =
  "pending" | "running" | "done" | "cancelled" | "failed";

export type PluginAction = Readonly<{
  status: PluginActionStatus;
  title: string;
  fields: readonly Readonly<{ label: string; value: string }>[];
  body: string;
  summary: string;
  url: string;
  error: string;
}>;

const ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
const STATUSES: readonly PluginActionStatus[] = [
  "pending",
  "running",
  "done",
  "cancelled",
  "failed",
];

export const isPluginBlock = (body: string) =>
  /^\{"id":"[\da-f-]{36}","plugin":"/.test(body.trimStart());

export function pluginActionId(value: unknown): string | null {
  return isRow(value) && ID.test(text(value.id)) && text(value.plugin)
    ? text(value.id)
    : null;
}

export function readPluginAction(value: unknown): PluginAction | null {
  if (!isRow(value) || !isRow(value.preview)) return null;
  const { preview } = value;
  const result = isRow(value.result) ? value.result : {};
  const url = text(result.url);
  return {
    status: STATUSES.find((status) => status === value.status) ?? "failed",
    title: text(preview.title),
    fields: rows(preview.fields, (row) => ({
      label: text(row.label),
      value: text(row.value),
    })),
    body: text(preview.body),
    summary: text(result.summary),
    url: /^https:\/\//i.test(url) ? url : "",
    error: text(result.error),
  };
}
