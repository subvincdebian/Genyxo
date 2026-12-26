import type { CodeStatus, FoundDocument } from "./code-api.ts";

const office = /\.(?:pdf|docx?|xlsx?|pptx?|od[tsp]|rtf|epub)$/i;
const plain = /\.(?:csv|tsv|txt|md)$/i;
const service =
  /^(?:readme|agents|claude|gemini|skill|memory|changelog|contributing|license|licence|notice|security|code_of_conduct|codeowners|requirements|robots|humans|llms|cmakelists|todo|copying|version)\b/i;

const baseName = (path: string) => path.split("/").at(-1) ?? path;

export const isPlain = (path: string) => plain.test(path);

export function isDocument(path: string): boolean {
  const parts = path.split("/");
  const name = parts.at(-1) ?? "";
  return (
    (office.test(name) || plain.test(name)) &&
    !service.test(name) &&
    !parts.some((part) => part.startsWith("."))
  );
}

export function freshDocuments(
  found: readonly FoundDocument[],
  status: CodeStatus | null,
  command: string,
): readonly FoundDocument[] {
  if (/^\s*git\b/i.test(command)) return [];
  return found.filter(
    ({ path }) =>
      isDocument(path) &&
      (!isPlain(path) ||
        !status?.git ||
        status.changes.some(
          (change) =>
            change.path === path ||
            (change.path.endsWith("/") && path.startsWith(change.path)),
        )),
  );
}

export type KeptFile = Readonly<{
  folder: string;
  path: string;
  name: string;
  library: number | null;
  state: "kept" | "local" | "large";
  changed: number;
}>;

export function nameFor(
  files: readonly KeptFile[],
  folder: string,
  path: string,
): string {
  const name = baseName(path);
  const taken = files.some(
    (file) =>
      file.name === name && (file.folder !== folder || file.path !== path),
  );
  return taken ? path : name;
}
