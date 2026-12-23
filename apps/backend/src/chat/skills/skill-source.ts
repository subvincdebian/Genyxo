import {
  BadGatewayException,
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash } from "node:crypto";

const DIRECTORY = "https://skills.sh/api/v1/skills";
const GITHUB_API = "https://api.github.com/repos";
const GITHUB_RAW = "https://raw.githubusercontent.com";
const MAX_REPLY = 6_000_000;
const MAX_FILES = 60;
const MAX_FILE = 100_000;
const MAX_TOTAL = 400_000;
const TIMEOUT_MS = 12_000;
const TEXT_FILE =
  /(^|\/)(LICENSE|README|Makefile|Dockerfile)$|\.(md|mdx|txt|json|jsonc|ya?ml|toml|csv|tsv|xml|html?|css|scss|svg|sql|graphql|py|js|mjs|cjs|jsx|ts|tsx|sh|bash|zsh|ps1|rb|go|rs|java|kt|swift|php|lua|r|pl|c|h|cpp|cs|tex|ini|cfg|env\.example|template|tmpl)$/i;
const SCRIPT_FILE =
  /\.(py|js|mjs|cjs|ts|sh|bash|zsh|ps1|rb|go|rs|php|lua|pl|exe|bin)$/i;

export type SkillView = "popular" | "trending" | "official";
export type SkillSafety = "safe" | "caution" | "danger" | "unchecked";
export interface SkillFile {
  path: string;
  contents: string;
}
export interface SkillListing {
  id: string;
  name: string;
  source: string;
  installs: number | null;
}
export interface SkillAudit {
  provider: string;
  status: "pass" | "warn" | "fail";
  summary: string;
}
export interface SkillPackage {
  id: string;
  name: string;
  description: string;
  source: string;
  url: string;
  installs: number | null;
  files: SkillFile[];
  hash: string;
  partial: boolean;
}
export interface SkillChoice {
  id: string;
  name: string;
}
interface GithubTarget {
  repo: string;
  ref: string;
  path: string;
}

const isRow = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown, limit: number) =>
  typeof value === "string"
    ? value.replace(/\0/g, "").trim().slice(0, limit)
    : "";
const count = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;

const SEGMENT = /^[\w.@:+-]+$/;
const safeSegments = (segments: string[]) =>
  segments.every((part) => SEGMENT.test(part) && !/^\.+$/.test(part));

export function directoryId(value: unknown) {
  const id = typeof value === "string" ? value : "";
  const segments = id.split("/");
  if (
    id.length > 300 ||
    segments.length < 2 ||
    segments.length > 5 ||
    !safeSegments(segments)
  )
    throw new BadRequestException("Unknown skill");
  return segments.map(encodeURIComponent).join("/");
}

export function parseGithubLink(value: unknown): GithubTarget {
  const refuse = () =>
    new BadRequestException("Use a link to a public GitHub repository");
  if (typeof value !== "string" || value.length > 600) throw refuse();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    throw refuse();
  }
  if (!["github.com", "www.github.com"].includes(url.hostname)) throw refuse();
  let parts: string[];
  try {
    parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    throw refuse();
  }
  const [owner, name, kind, ref = "HEAD", ...rest] = parts;
  if (!owner || !name || (kind && kind !== "tree" && kind !== "blob"))
    throw refuse();
  const target = {
    repo: `${owner}/${name.replace(/\.git$/, "")}`,
    ref,
    path: rest.join("/").replace(/(^|\/)SKILL\.md$/i, ""),
  };
  if (!validTarget(target)) throw refuse();
  return target;
}

function validTarget({ repo, ref, path }: GithubTarget) {
  return (
    safeSegments([...repo.split("/"), ref]) &&
    path
      .split("/")
      .filter(Boolean)
      .every((part) => !/^\.+$/.test(part) && !/[\\\0?#]/.test(part))
  );
}

const githubId = ({ repo, ref, path }: GithubTarget) =>
  `github:${repo}@${ref}${path ? `/${path}` : ""}`;
export const isGithubId = (id: string) => id.startsWith("github:");

function githubTarget(id: string): GithubTarget {
  const match = /^github:([^/@]+\/[^/@]+)@([^/]+)(?:\/(.+))?$/.exec(id);
  const target = match && {
    repo: match[1],
    ref: match[2],
    path: match[3] || "",
  };
  if (!target || id.length > 600 || !validTarget(target))
    throw new BadRequestException("Unknown skill");
  return target;
}

export function readFrontmatter(markdown: string) {
  const block = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)?.[1] || "";
  const lines = block.split(/\r?\n/);
  const read = (key: string) => {
    const at = lines.findIndex((line) => line.startsWith(`${key}:`));
    if (at < 0) return "";
    const first = lines[at].slice(key.length + 1).trim();
    const folded = /^[|>][+-]?$/.test(first) ? [] : [first];
    for (const line of lines.slice(at + 1)) {
      if (line.trim() && !/^\s/.test(line)) break;
      folded.push(line.trim());
    }
    const joined = folded.filter(Boolean).join(" ");
    return /^(["']).*\1$/.test(joined) ? joined.slice(1, -1) : joined;
  };
  return { name: read("name"), description: read("description") };
}

export function packSkill(
  base: { id: string; source: string; url: string; installs: number | null },
  slug: string,
  received: SkillFile[],
  dropped = false,
): SkillPackage {
  let total = 0;
  let partial = dropped;
  const files: SkillFile[] = [];
  const main = received.find((file) => /^SKILL\.md$/i.test(file.path));
  if (!main) throw new NotFoundException("This skill has no SKILL.md");
  if (main.contents.length > MAX_FILE)
    throw new BadRequestException("This skill is too large");
  for (const file of [main, ...received.filter((item) => item !== main)]) {
    if (SCRIPT_FILE.test(file.path)) partial = true;
    if (
      files.length >= MAX_FILES ||
      file.contents.length > MAX_FILE ||
      total + file.contents.length > MAX_TOTAL ||
      file.contents.includes("\0")
    ) {
      partial = true;
      continue;
    }
    total += file.contents.length;
    files.push(file === main ? { ...file, path: "SKILL.md" } : file);
  }
  files.sort((a, b) =>
    a.path === "SKILL.md"
      ? -1
      : b.path === "SKILL.md"
        ? 1
        : a.path < b.path
          ? -1
          : 1,
  );
  const meta = readFrontmatter(main.contents);
  return {
    ...base,
    name: text(meta.name, 100) || slug.slice(0, 100),
    description: text(meta.description, 1000),
    files,
    hash: createHash("sha256").update(JSON.stringify(files)).digest("hex"),
    partial,
  };
}

function directoryToken() {
  const holder = (globalThis as Record<symbol, unknown>)[
    Symbol.for("@vercel/request-context")
  ] as
    | { get?: () => { headers?: Record<string, string> } | undefined }
    | undefined;
  return (
    holder?.get?.()?.headers?.["x-vercel-oidc-token"] ||
    process.env.VERCEL_OIDC_TOKEN ||
    ""
  );
}

async function request(url: string, headers: Record<string, string>) {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { "User-Agent": "Genyxo", ...headers },
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (Number(response.headers.get("content-length")) > MAX_REPLY)
      throw new Error("too large");
    const body = await response.text();
    if (body.length > MAX_REPLY) throw new Error("too large");
    return { status: response.status, body };
  } catch {
    throw new BadGatewayException("The skill source did not respond");
  }
}

function json(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new BadGatewayException("The skill source sent an unreadable reply");
  }
}

async function directory(path: string): Promise<unknown> {
  const token = directoryToken();
  if (!token)
    throw new ServiceUnavailableException("The skill directory is not enabled");
  const { status, body } = await request(DIRECTORY + path, {
    Authorization: `Bearer ${token}`,
  });
  if (status === 404) throw new NotFoundException("Skill not found");
  if (status === 401 || status === 403)
    throw new ServiceUnavailableException("The skill directory is not enabled");
  if (status !== 200)
    throw new BadGatewayException("The skill directory did not respond");
  return json(body);
}

function listing(value: unknown): SkillListing | null {
  if (!isRow(value)) return null;
  try {
    directoryId(value.id);
  } catch {
    return null;
  }
  const id = value.id as string;
  return {
    id,
    name: text(value.name, 100) || id.split("/").at(-1)!,
    source: text(value.source, 200) || id.split("/").slice(0, -1).join("/"),
    installs: count(value.installs),
  };
}
const listings = (value: unknown) =>
  (Array.isArray(value) ? value : [])
    .map(listing)
    .filter((item): item is SkillListing => item !== null);

export async function browseDirectory(
  view: SkillView,
  page: number,
  size: number,
) {
  if (view === "official") {
    const reply = await directory("/curated");
    const owners = isRow(reply) && Array.isArray(reply.data) ? reply.data : [];
    const items = owners
      .flatMap((owner) => (isRow(owner) ? listings(owner.skills) : []))
      .sort((a, b) => (b.installs || 0) - (a.installs || 0));
    return {
      items: items.slice(page * size, (page + 1) * size),
      hasMore: items.length > (page + 1) * size,
    };
  }
  const reply = await directory(
    `?view=${view === "trending" ? "trending" : "all-time"}&page=${page}&per_page=${size}`,
  );
  const row = isRow(reply) ? reply : {};
  return {
    items: listings(row.data),
    hasMore: isRow(row.pagination) && row.pagination.hasMore === true,
  };
}

export async function searchDirectory(query: string, limit: number) {
  const reply = await directory(
    `/search?q=${encodeURIComponent(query)}&limit=${limit}`,
  );
  const row = isRow(reply) ? reply : {};
  return { items: listings(row.data ?? row.skills), hasMore: false };
}

export async function directoryAudits(
  id: string,
): Promise<SkillAudit[] | null> {
  let reply: unknown;
  try {
    reply = await directory(`/audit/${directoryId(id)}`);
  } catch (error) {
    if (error instanceof NotFoundException) return null;
    throw error;
  }
  const audits =
    isRow(reply) && Array.isArray(reply.audits) ? reply.audits : [];
  const read = audits.filter(isRow).map((audit): SkillAudit => ({
    provider: text(audit.provider, 60),
    status:
      audit.status === "pass" || audit.status === "fail"
        ? audit.status
        : "warn",
    summary: text(audit.summary, 200),
  }));
  return read.length ? read : null;
}

export function safetyOf(audits: SkillAudit[] | null): SkillSafety {
  if (!audits?.length) return "unchecked";
  if (audits.some((audit) => audit.status === "fail")) return "danger";
  return audits.some((audit) => audit.status === "warn") ? "caution" : "safe";
}

export async function directorySkill(id: string): Promise<SkillPackage> {
  const path = directoryId(id);
  const reply = await directory(`/${path}`);
  const row = isRow(reply) ? reply : {};
  if (!Array.isArray(row.files))
    throw new NotFoundException("This skill has no files to install");
  let dropped = false;
  const files = row.files.filter(isRow).flatMap((file) => {
    if (typeof file.path === "string" && typeof file.contents === "string")
      return [{ path: file.path.slice(0, 300), contents: file.contents }];
    dropped = true;
    return [];
  });
  return packSkill(
    {
      id,
      source: text(row.source, 200) || id.split("/").slice(0, -1).join("/"),
      url: `https://skills.sh/${path}`,
      installs: count(row.installs),
    },
    id.split("/").at(-1)!,
    files,
    dropped,
  );
}

async function github(path: string, accept: string, basic: string) {
  const { status, body } = await request(`${GITHUB_API}/${path}`, {
    Accept: accept,
    ...(basic ? { Authorization: `Basic ${basic}` } : {}),
  });
  if (status === 403 || status === 429)
    throw new ServiceUnavailableException(
      "GitHub is limiting requests, try again later",
    );
  if (status !== 200)
    throw new NotFoundException("Public GitHub repository not found");
  return body;
}

export async function githubSkill(
  from: { id: string } | { link: unknown },
  basic: string,
): Promise<SkillPackage | { choices: SkillChoice[] }> {
  const target =
    "id" in from ? githubTarget(from.id) : parseGithubLink(from.link);
  const sha = (
    await github(
      `${target.repo}/commits/${encodeURIComponent(target.ref)}`,
      "application/vnd.github.sha",
      basic,
    )
  ).trim();
  if (!/^[\da-f]{40}$/.test(sha))
    throw new BadGatewayException("GitHub sent an unreadable reply");
  const reply = json(
    await github(
      `${target.repo}/git/trees/${sha}?recursive=1`,
      "application/vnd.github+json",
      basic,
    ),
  );
  const blobs = (isRow(reply) && Array.isArray(reply.tree) ? reply.tree : [])
    .filter(isRow)
    .filter((row) => row.type === "blob" && typeof row.path === "string")
    .map((row) => ({ path: row.path as string, size: count(row.size) || 0 }));
  const inside = target.path ? `${target.path}/` : "";
  const folders = blobs
    .filter(
      ({ path }) => path.startsWith(inside) && /(^|\/)SKILL\.md$/i.test(path),
    )
    .map(({ path }) => path.replace(/\/?SKILL\.md$/i, ""));
  if (!folders.length)
    throw new NotFoundException("There is no SKILL.md in this repository");
  if (folders.length > 1 && !folders.includes(target.path))
    return {
      choices: folders.slice(0, 200).map((path) => ({
        id: githubId({ ...target, path }),
        name: path.split("/").at(-1) || target.repo.split("/")[1],
      })),
    };
  const folder = folders.includes(target.path) ? target.path : folders[0];
  const root = folder ? `${folder}/` : "";
  const nested = folders.filter(
    (path) => path !== folder && path.startsWith(root),
  );
  const own = blobs.filter(
    ({ path }) =>
      path.startsWith(root) &&
      !nested.some((other) => path.startsWith(`${other}/`)),
  );
  const isMain = (path: string) => /^SKILL\.md$/i.test(path.slice(root.length));
  const wanted = own
    .filter(({ path, size }) => TEXT_FILE.test(path) && size <= MAX_FILE)
    .sort((a, b) => Number(isMain(b.path)) - Number(isMain(a.path)))
    .slice(0, MAX_FILES);
  const files: SkillFile[] = [];
  for (let at = 0; at < wanted.length; at += 10)
    files.push(
      ...(await Promise.all(
        wanted.slice(at, at + 10).map(async ({ path }) => {
          const file = await request(
            `${GITHUB_RAW}/${target.repo}/${sha}/${path.split("/").map(encodeURIComponent).join("/")}`,
            {},
          );
          if (file.status !== 200)
            throw new BadGatewayException("GitHub did not return a skill file");
          return { path: path.slice(root.length), contents: file.body };
        }),
      )),
    );
  return packSkill(
    {
      id: githubId({ ...target, path: folder }),
      source: target.repo,
      url: `https://github.com/${target.repo}/tree/${encodeURIComponent(target.ref)}${folder ? `/${folder.split("/").map(encodeURIComponent).join("/")}` : ""}`,
      installs: null,
    },
    folder.split("/").at(-1) || target.repo.split("/")[1],
    files,
    wanted.length < own.length,
  );
}
