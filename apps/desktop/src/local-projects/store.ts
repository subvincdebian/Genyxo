// A project directory contains only explicitly created, Windows-profile-local labels.
// File bytes are never stored in it or attached to a chat. They live in window memory.
export const LIMIT = {
  projects: 20,
  files: 20,
  bytes: 65536,
  total: 524288,
  hits: 50,
} as const;
export const DIRECTORY_KEY = "genyxo.desktop.local-projects.v1";
export const ACCEPT =
  ".txt,.md,.rst,.csv,.tsv,.json,.toml,.yaml,.yml,.html,.css,.js,.jsx,.ts,.tsx,.py,.rs,.c,.h,.cpp,.go,.diff,.patch,.log";
export type Project = { id: string; name: string };
export type Document = { name: string; text: string };
export type Bundle = {
  version: 1;
  kind: "genyxo-local-project";
  name: string;
  files: Document[];
};
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const suffixes = new Set(ACCEPT.split(","));
const bytes = (s: string) => new TextEncoder().encode(s).byteLength;
const folded = (s: string) => s.normalize("NFC").toLowerCase();
function fail(code: string): never {
  throw new Error(code);
}
function object(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function cleanName(v: unknown, max: number): v is string {
  if (
    typeof v !== "string" ||
    !v.length ||
    v.trim() !== v ||
    v.length > max ||
    v === "." ||
    v === ".."
  )
    return false;
  for (const ch of v) {
    const n = ch.codePointAt(0)!;
    if (
      n < 32 ||
      n === 127 ||
      (n >= 128 && n <= 159) ||
      "/\\:".includes(ch) ||
      (n >= 0x202a && n <= 0x202e) ||
      (n >= 0x2066 && n <= 0x2069)
    )
      return false;
  }
  return true;
}
export function fileName(v: unknown): v is string {
  return (
    cleanName(v, 160) &&
    !v.startsWith(".") &&
    suffixes.has(v.slice(v.lastIndexOf(".")).toLowerCase())
  );
}
function fileText(v: unknown): v is string {
  if (typeof v !== "string" || bytes(v) > LIMIT.bytes) return false;
  for (const ch of v) {
    const n = ch.codePointAt(0)!;
    if ((n < 32 && n !== 9 && n !== 10 && n !== 13) || (n >= 127 && n <= 159))
      return false;
  }
  return true;
}
export function readDirectory(raw: string | null): Project[] {
  if (raw === null) return [];
  if (raw.length > 12000) fail("directory");
  let d;
  try {
    d = JSON.parse(raw);
  } catch {
    fail("directory");
  }
  if (
    !object(d) ||
    d.version !== 1 ||
    !Array.isArray(d.projects) ||
    d.projects.length > LIMIT.projects
  )
    fail("directory");
  const ids = new Set(),
    names = new Set();
  return d.projects.map((p: unknown) => {
    if (
      !object(p) ||
      typeof p.id !== "string" ||
      !uuid.test(p.id) ||
      !cleanName(p.name, 80) ||
      ids.has(p.id) ||
      names.has(folded(p.name))
    )
      fail("directory");
    ids.add(p.id);
    names.add(folded(p.name));
    return { id: p.id, name: p.name };
  });
}
export function createProject(
  rows: Project[],
  name: string,
  id: string,
): Project[] {
  name = name.trim().normalize("NFC");
  if (!cleanName(name, 80) || !uuid.test(id) || rows.some((p) => p.id === id))
    fail("name");
  if (rows.some((p) => folded(p.name) === folded(name))) fail("duplicate");
  if (rows.length >= LIMIT.projects) fail("limit");
  return [...rows, { id, name }];
}
function checkedDocuments(files: unknown): Document[] {
  if (!Array.isArray(files) || files.length > LIMIT.files) fail("limit");
  const names = new Set();
  let total = 0;
  return files.map((d: unknown) => {
    if (!object(d) || !fileName(d.name) || !fileText(d.text)) fail("file");
    if (names.has(folded(d.name))) fail("duplicate");
    names.add(folded(d.name));
    total += bytes(d.text);
    if (total > LIMIT.total) fail("limit");
    return { name: d.name, text: d.text };
  });
}
export async function readDocument(file: File): Promise<Document> {
  if (!fileName(file.name)) fail("file");
  if (
    !Number.isSafeInteger(file.size) ||
    file.size < 0 ||
    file.size > LIMIT.bytes
  )
    fail("limit");
  const buf = await file.arrayBuffer();
  if (buf.byteLength !== file.size) fail("file");
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    fail("file");
  }
  return checkedDocuments([{ name: file.name, text }])[0];
}
export function openBundle(raw: string): { name: string; files: Document[] } {
  if (raw.length > 2 * 1024 * 1024) fail("limit");
  let b;
  try {
    b = JSON.parse(raw);
  } catch {
    fail("backup");
  }
  if (
    !object(b) ||
    b.version !== 1 ||
    b.kind !== "genyxo-local-project" ||
    !cleanName(b.name, 80)
  )
    fail("backup");
  return { name: b.name, files: checkedDocuments(b.files) };
}
export function makeBundle(project: Project, files: Document[]): string {
  const b: Bundle = {
    version: 1,
    kind: "genyxo-local-project",
    name: project.name,
    files: checkedDocuments(files),
  };
  return JSON.stringify(b);
}
export const makeSession = () => new Map<string, Document[]>();
export const session = makeSession();
export function appendFiles(
  cache: Map<string, Document[]>,
  id: string,
  files: Document[],
) {
  const next = checkedDocuments([...(cache.get(id) ?? []), ...files]);
  let total = 0;
  for (const [key, items] of cache) {
    if (key !== id) for (const d of items) total += bytes(d.text);
  }
  for (const d of next) total += bytes(d.text);
  if (total > LIMIT.total) fail("limit");
  cache.set(id, next);
}
export function searchFiles(
  projects: Project[],
  cache: Map<string, Document[]>,
  scope: string,
  query: string,
) {
  const term = folded(query.trim().slice(0, 128));
  const hits: {
    project: Project;
    name: string;
    line: number;
    snippet: string;
  }[] = [];
  if (!term) return { hits, truncated: false };
  for (const project of projects) {
    if (scope && scope !== project.id) continue;
    for (const f of cache.get(project.id) ?? []) {
      let number = 0;
      for (const line of f.text.split(/\r\n|\r|\n/)) {
        number++;
        const at = folded(line).indexOf(term);
        if (at < 0) continue;
        if (hits.length === LIMIT.hits) return { hits, truncated: true };
        const from = Math.max(0, at - 45);
        const end = Math.min(line.length, at + term.length + 55);
        hits.push({
          project,
          name: f.name,
          line: number,
          snippet:
            (from ? "…" : "") +
            line.slice(from, end) +
            (end < line.length ? "…" : ""),
        });
      }
    }
  }
  return { hits, truncated: false };
}
let epoch = 0;
const watchers = new Set<() => void>();
export function sessionEpoch() {
  return epoch;
}
export function clearProjectSession() {
  session.clear();
  epoch++;
  for (const cb of watchers) cb();
}
export function listenSession(cb: () => void) {
  watchers.add(cb);
  return () => {
    watchers.delete(cb);
  };
}
