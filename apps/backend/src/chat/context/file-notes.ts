import type { IAttachedFile } from "../message.entity";
import { selectProjectFileContext } from "../workspace/project-fragments";

const WHOLE = 1_500;
const EXCERPTS = 4_500;
const OUTLINE_LINES = 24;
const READ = 9_000;

export const CODE_GUIDE = "genyxo-code.txt";
export const CODE_RESULTS = "genyxo-code-results.txt";
const FULL_RESULTS = 4;

export function outlineOf(text: string): string {
  const lines = text.split(/\r?\n/);
  const heads = lines.filter((line) => {
    const value = line.trim();
    if (value.length < 3 || value.length > 110) return false;
    return (
      /^#{1,4}\s/.test(value) ||
      /^(\d+\.)+\d*\s+\p{Lu}/u.test(value) ||
      /^(chapter|section|part|глава|раздел|розділ|частина|часть)\b/iu.test(
        value,
      ) ||
      /^(export |public |async )*(class|interface|function|def|fn|type)\s+\w/.test(
        value,
      )
    );
  });
  const chosen = heads.length
    ? heads
    : lines.filter((line) => line.trim()).slice(0, 3);
  return chosen
    .slice(0, OUTLINE_LINES)
    .map((line) => line.trim().slice(0, 110))
    .join("\n");
}

export function excerptsOf(
  file: Pick<IAttachedFile, "name" | "extracted_text" | "note">,
  question: string,
  room = EXCERPTS,
): string {
  const text = file.extracted_text ?? "";
  const found = selectProjectFileContext(
    [{ name: file.name, extracted_text: text }],
    question,
    room,
  );
  return [
    `This is a shortened view of ${file.name} (${text.length} characters in full). Call genyxo_read_file when the answer needs another part; never claim to have read the parts that are not here.`,
    file.note ? `About the file: ${file.note}` : "",
    `Outline:\n${outlineOf(text)}`,
    `Relevant parts:\n${found.text}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function shortenFile(
  file: IAttachedFile,
  question: string,
  room = EXCERPTS,
): IAttachedFile {
  const text = file.extracted_text;
  if (!text || file.name === CODE_GUIDE || file.name === CODE_RESULTS)
    return file;
  if (text.length <= Math.max(WHOLE, room * 1.3)) return file;
  return {
    ...file,
    data: undefined,
    extracted_text: excerptsOf(file, question, room),
  };
}

interface WithFiles {
  files?: IAttachedFile[] | null;
}

const middleOut = (text: string, head: number, tail: number) =>
  text.length <= head + tail + 80
    ? text
    : `${text.slice(0, head)}\n[… shortened, run it again to see everything …]\n${text.slice(-tail)}`;

export function ageCodeFiles<T extends WithFiles>(messages: T[]): void {
  let guides = 0;
  let results = 0;
  for (let index = messages.length - 1; index >= 0; index--) {
    const files = messages[index].files;
    if (!files?.length) continue;
    const kept: IAttachedFile[] = [];
    let changed = false;
    for (const file of files) {
      if (file.name === CODE_GUIDE && guides++ > 0) {
        changed = true;
        continue;
      }
      if (
        file.name === CODE_RESULTS &&
        results++ >= FULL_RESULTS &&
        (file.extracted_text?.length ?? 0) > 1_000
      ) {
        changed = true;
        kept.push({
          ...file,
          data: undefined,
          extracted_text: middleOut(file.extracted_text!, 500, 300),
        });
        continue;
      }
      kept.push(file);
    }
    if (changed) messages[index].files = kept;
  }
}

export function lostGuide(messages: readonly WithFiles[]) {
  const names = new Set(
    messages.flatMap(({ files }) => (files ?? []).map(({ name }) => name)),
  );
  return names.has(CODE_RESULTS) && !names.has(CODE_GUIDE);
}

const NAME = "genyxo_read_file";
export const isFileTool = (name: string) => name === NAME;
export const fileToolActivity = () => "Reading the file";
const DESCRIPTION =
  "Read more of a file attached in this chat: the parts about some words, or the text from a position. For a picture or a scan, put the question about it into find to look at it again.";
const PARAMETERS = {
  type: "object",
  properties: {
    name: { type: "string", description: "File name as shown in the chat" },
    find: {
      type: "string",
      description: "Words to look for, or a question about a picture",
    },
    from: {
      type: "number",
      description: "Character position to read from, for reading in order",
    },
  },
  required: ["name"],
};
export const fileToolDeclaration = () => ({
  name: NAME,
  description: DESCRIPTION,
  parameters: PARAMETERS,
});

export const isVisual = (file: IAttachedFile) =>
  Boolean(file.data) &&
  !file.extracted_text &&
  (file.mime_type.startsWith("image/") || file.mime_type === "application/pdf");

export function findFile(files: readonly IAttachedFile[], name: unknown) {
  const wanted = typeof name === "string" ? name.trim().toLowerCase() : "";
  return wanted
    ? (files.find((item) => item.name.toLowerCase() === wanted) ??
        files.find((item) => item.name.toLowerCase().includes(wanted)))
    : undefined;
}

export function readFilePart(
  files: readonly IAttachedFile[],
  input: { name?: unknown; find?: unknown; from?: unknown },
) {
  const named = files.filter((file) => file.extracted_text);
  const file = findFile(named, input.name);
  if (!file)
    return {
      error: "There is no such file with text in this chat.",
      files: named.map((item) => item.name),
    };
  const text = file.extracted_text!;
  const find = typeof input.find === "string" ? input.find.trim() : "";
  if (find)
    return {
      name: file.name,
      length: text.length,
      parts: selectProjectFileContext(
        [{ name: file.name, extracted_text: text }],
        find,
        READ,
      ).text,
    };
  const from = Math.min(
    Math.max(0, Math.floor(Number(input.from) || 0)),
    text.length,
  );
  const end = Math.min(text.length, from + READ);
  return {
    name: file.name,
    length: text.length,
    from,
    text: text.slice(from, end),
    ...(end < text.length ? { next: end } : {}),
  };
}
