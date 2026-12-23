import { TOTAL_LIMIT } from "./attachments.ts";
import type { TurnFile } from "./api.ts";

export const PROJECT_FILES = 20;

const folders = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "target",
  "vendor",
  "coverage",
  "__pycache__",
  "venv",
]);
const secret =
  /^(?:\.env.*|\.npmrc|\.netrc|\.pypirc|id_(?:rsa|dsa|ecdsa|ed25519)|credentials.*|secrets?\..*|.*\.(?:pem|key|p12|pfx|jks|keystore|kdbx|ppk))$/i;
const media =
  /\.(?:png|jpe?g|gif|webp|avif|ico|bmp|svg|mp3|wav|ogg|mp4|mov|webm|zip|gz|7z|rar|exe|dll|bin|woff2?|ttf|otf|lock|map|pyc|class|o|so|db|sqlite)$/i;

export const isSecret = (path: string) =>
  secret.test(path.split("/").at(-1) ?? "");

export function belongsToProject(path: string): boolean {
  const parts = path.split("/").filter(Boolean);
  const name = parts.at(-1) ?? "";
  return (
    name !== "" &&
    !name.startsWith(".") &&
    !secret.test(name) &&
    !media.test(name) &&
    !parts
      .slice(0, -1)
      .some((part) => part.startsWith(".") || folders.has(part.toLowerCase()))
  );
}

export type FoundFile = Readonly<{ path: string; file: File }>;

const depth = (path: string) => path.split("/").length;
export function chooseDocuments(
  found: readonly FoundFile[],
  room: number,
): readonly FoundFile[] {
  return found
    .filter(
      ({ path, file }) =>
        belongsToProject(path) && file.size > 0 && file.size <= TOTAL_LIMIT,
    )
    .sort(
      (first, second) =>
        depth(first.path) - depth(second.path) ||
        first.path.localeCompare(second.path),
    )
    .slice(0, Math.max(0, room));
}

export function uniqueName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const [base, end] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let index = 2; ; index += 1) {
    const next = `${base} (${index})${end}`;
    if (!taken.has(next)) return next;
  }
}

export function inBatches(files: readonly TurnFile[]): readonly TurnFile[][] {
  const batches: TurnFile[][] = [];
  let size = 0;
  for (const file of files) {
    const last = batches.at(-1);
    if (last && size + file.size <= TOTAL_LIMIT) {
      last.push(file);
      size += file.size;
    } else {
      batches.push([file]);
      size = file.size;
    }
  }
  return batches;
}

export function repositoryName(value: string): string | null {
  const match = value
    .trim()
    .match(
      /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)?([a-z\d][a-z\d-]{0,38})\/([\w.-]{1,100})(?:[/?#].*)?$/i,
    );
  if (!match) return null;
  const name = match[2].replace(/\.git$/i, "");
  return /^\.*$/.test(name) ? null : `${match[1]}/${name}`;
}

const entries = (reader: FileSystemDirectoryReader) =>
  new Promise<FileSystemEntry[]>((resolve, reject) =>
    reader.readEntries(resolve, reject),
  );
const fileOf = (entry: FileSystemFileEntry) =>
  new Promise<File>((resolve, reject) => entry.file(resolve, reject));

const FOUND_LIMIT = 2_000;
async function walk(entry: FileSystemEntry, found: FoundFile[]) {
  if (found.length >= FOUND_LIMIT) return;
  const path = entry.fullPath.replace(/^\//, "");
  if (entry.isFile) {
    found.push({ path, file: await fileOf(entry as FileSystemFileEntry) });
    return;
  }
  if (!belongsToProject(`${path}/x`)) return;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  for (;;) {
    const part = await entries(reader);
    if (!part.length) return;
    for (const child of part) await walk(child, found);
  }
}

export async function droppedFiles(data: DataTransfer): Promise<{
  files: readonly FoundFile[];
  folder: boolean;
}> {
  const dropped = [...data.items].flatMap((item) => {
    const entry = item.kind === "file" ? item.webkitGetAsEntry() : null;
    return entry ? [entry] : [];
  });
  const plain = [...data.files].map((file) => ({ path: file.name, file }));
  const folder = dropped.some((entry) => entry.isDirectory);
  if (!folder) return { files: plain, folder };
  const files: FoundFile[] = [];
  for (const entry of dropped) await walk(entry, files);
  return { files, folder };
}
