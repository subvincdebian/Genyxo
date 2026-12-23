import type { WorkspaceFile } from "./types";

export const PROJECT_FILES = 20;
export const FILE_LIMIT = 3_000_000;

const folders = new Set(["node_modules", "dist", "build", "out", "target", "vendor", "coverage", "__pycache__", "venv"]);
const secret = /^(?:\.env.*|\.npmrc|\.netrc|\.pypirc|id_(?:rsa|dsa|ecdsa|ed25519)|credentials.*|secrets?\..*|.*\.(?:pem|key|p12|pfx|jks|keystore|kdbx|ppk))$/i;
const media = /\.(?:png|jpe?g|gif|webp|avif|ico|bmp|svg|mp3|wav|ogg|mp4|mov|webm|zip|gz|7z|rar|exe|dll|bin|woff2?|ttf|otf|lock|map|pyc|class|o|so|db|sqlite)$/i;
const documents: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export type FoundFile = Readonly<{ path: string; file: File }>;

function belongsToProject(path: string) {
  const parts = path.split("/").filter(Boolean);
  const name = parts.at(-1) ?? "";
  return name !== "" && !name.startsWith(".") && !secret.test(name) && !media.test(name)
    && !parts.slice(0, -1).some((part) => part.startsWith(".") || folders.has(part.toLowerCase()));
}

const depth = (path: string) => path.split("/").length;

function uniqueName(name: string, taken: ReadonlySet<string>) {
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const [base, end] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let index = 2; ; index += 1) {
    const next = `${base} (${index})${end}`;
    if (!taken.has(next)) return next;
  }
}

function encode(bytes: Uint8Array) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

async function readDocument(file: File): Promise<WorkspaceFile | null> {
  if (!file.size || file.size > FILE_LIMIT) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let type = documents[file.name.split(".").at(-1)?.toLowerCase() ?? ""];
  if (!type) {
    if (bytes.subarray(0, 8_192).includes(0)) return null;
    try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return null; }
    type = "text/plain";
  }
  return { name: file.name, mime_type: type, size: file.size, data: encode(bytes) };
}

export async function readProjectFiles(found: readonly FoundFile[], folder: boolean, taken: readonly string[]) {
  const names = new Set(taken);
  const files: WorkspaceFile[] = [];
  const candidates = found
    .filter(({ path }) => folder ? belongsToProject(path) : !secret.test(path) && !media.test(path))
    .sort((first, second) => depth(first.path) - depth(second.path) || first.path.localeCompare(second.path));
  for (const { path, file } of candidates) {
    if (names.size >= PROJECT_FILES) break;
    const read = await readDocument(file).catch(() => null);
    if (!read) continue;
    const label = folder ? path.split("/").slice(1).join("/") || path : file.name;
    const name = uniqueName(label.replaceAll("/", " › ").slice(-200), names);
    names.add(name);
    files.push({ ...read, name });
  }
  return files;
}

export function inBatches(files: readonly WorkspaceFile[]) {
  const batches: WorkspaceFile[][] = [];
  let size = 0;
  for (const file of files) {
    const next = file.size ?? 0;
    const last = batches.at(-1);
    if (last && size + next <= FILE_LIMIT) { last.push(file); size += next; }
    else { batches.push([file]); size = next; }
  }
  return batches;
}

export function repositoryName(value: string) {
  const match = value.trim().match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)?([a-z\d][a-z\d-]{0,38})\/([\w.-]{1,100})(?:[/?#].*)?$/i);
  if (!match) return null;
  const name = match[2].replace(/\.git$/i, "");
  return /^\.*$/.test(name) ? null : `${match[1]}/${name}`;
}

const entries = (reader: FileSystemDirectoryReader) => new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
const fileOf = (entry: FileSystemFileEntry) => new Promise<File>((resolve, reject) => entry.file(resolve, reject));

async function walk(entry: FileSystemEntry, found: FoundFile[]) {
  if (found.length >= 2_000) return;
  const path = entry.fullPath.replace(/^\//, "");
  if (entry.isFile) { found.push({ path, file: await fileOf(entry as FileSystemFileEntry) }); return; }
  if (!belongsToProject(`${path}/x`)) return;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  for (;;) {
    const part = await entries(reader);
    if (!part.length) return;
    for (const child of part) await walk(child, found);
  }
}

export async function droppedFiles(data: DataTransfer): Promise<{ files: readonly FoundFile[]; folder: boolean }> {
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
