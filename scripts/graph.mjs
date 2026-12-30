import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  lstatSync,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { posix as path } from "node:path";
import { indexSources } from "./code-index.mjs";

export function checkPaths(paths) {
  const seen = new Map();
  for (const file of paths) {
    for (let f = file; f !== "."; f = path.dirname(f)) {
      if (f === "/" || f === "..") throw Error("Invalid project path: " + file);
      const key = f.toLowerCase();
      if (seen.get(key) === f) break;
      if (seen.has(key))
        throw Error("Case collision: " + f + " and " + seen.get(key));
      seen.set(key, f);
      if (lstatSync(f, { throwIfNoEntry: false })?.isSymbolicLink())
        throw Error("Symlink in project path: " + f);
    }
  }
}
export function inventory() {
  const entries = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  )
    .split("\0")
    .filter(Boolean)
    .sort();
  checkPaths(entries);
  return entries.filter((f) => existsSync(f) && f !== jsonPath);
}
const owner = (f) => f.split("/").slice(0, 2).join("/");
const read = (f) => readFileSync(f, "utf8").replaceAll("\r\n", "\n");
export function cycles(edges) {
  const adj = new Map();
  for (const { from, to } of edges) {
    if (!adj.has(from)) adj.set(from, []);
    adj.get(from).push(to);
  }
  const active = new Set(),
    stack = [],
    ids = new Map(),
    low = new Map(),
    result = [];
  function visit(v) {
    ids.set(v, ids.size);
    low.set(v, ids.get(v));
    active.add(v);
    stack.push(v);
    for (const w of adj.get(v) ?? []) {
      if (!ids.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (active.has(w)) low.set(v, Math.min(low.get(v), ids.get(w)));
    }
    if (low.get(v) !== ids.get(v)) return;
    const group = [];
    do {
      const w = stack.pop();
      active.delete(w);
      group.push(w);
    } while (group.at(-1) !== v);
    if (group.length > 1 || adj.get(v)?.includes(v)) result.push(group.sort());
  }
  for (const v of adj.keys()) if (!ids.has(v)) visit(v);
  return result;
}

export function build(files = inventory()) {
  const packages = files
    .filter((f) => /^(apps|packages)\/[^/]+\/package\.json$/.test(f))
    .map((f) => {
      const manifest = JSON.parse(read(f));
      return {
        name: manifest.name,
        dir: owner(f),
        dependencies: Object.keys({
          ...manifest.dependencies,
          ...manifest.devDependencies,
          ...manifest.peerDependencies,
          ...manifest.optionalDependencies,
        }).sort(),
      };
    });
  const dependencies = [];
  for (const pkg of packages)
    for (const other of packages)
      if (pkg.dependencies.includes(other.name))
        dependencies.push({ from: pkg.dir, to: other.dir });
  const sources = new Map(
    files
      .filter(
        (f) =>
          /^(apps|packages)\/[^/]+\/(?:(?:src|app|cmd|internal)\/.*|[^/]+)\.(?:[cm]?[jt]sx?|go|py)$/.test(
            f,
          ) &&
          !/(\.d\.ts|\.spec\.\w+|\.test(?:-spec)?\.\w+|_test\.go|\/test_[^/]+\.py)$|\/(__tests__|fixtures)\//.test(
            f,
          ),
      )
      .map((f) => [f, read(f)]),
  );
  const index = indexSources(sources, packages);
  return {
    version: 1,
    packages: packages.map(({ name, dir }) => ({ name, dir })),
    dependencies,
    ...index,
    cycles: cycles(index.imports),
    valueCycles: cycles(index.imports.filter((edge) => !edge.typesOnly)),
  };
}

export function boundaries(g) {
  const problems = g.unresolved.map(
    ({ file, spec }) => "Unresolved local import: " + file + " -> " + spec,
  );
  for (const c of cycles(g.dependencies))
    problems.push("Workspace cycle: " + c.join(", "));
  for (const { from, to } of [...g.imports, ...g.dependencies]) {
    const a = owner(from),
      b = owner(to);
    if (a === b) continue;
    if (
      b.startsWith("apps/") ||
      !g.dependencies.some((d) => d.from === a && d.to === b)
    )
      problems.push("Invalid dependency: " + from + " -> " + to);
  }
  return [...new Set(problems)];
}

export function impact(g, input) {
  const key = path.normalize(input.replaceAll("\\", "/")).replace(/\/$/, "");
  const roots = g.files.filter((f) => f === key || f.startsWith(key + "/"));
  if (!roots.length) throw Error("No indexed source: " + key);
  const consumers = new Map();
  for (const { from, to } of [...g.imports, ...g.calls, ...g.api]) {
    if (!consumers.has(to)) consumers.set(to, new Set());
    consumers.get(to).add(from);
  }
  const distance = new Map(roots.map((f) => [f, 0]));
  for (const [file, level] of distance) {
    for (const next of consumers.get(file) ?? [])
      if (!distance.has(next)) distance.set(next, level + 1);
  }
  const affected = [...distance]
    .filter(([, d]) => d > 0)
    .map(([file, depth]) => ({ file, depth }));
  // Keep package-level consumers separate from evidence of file-level use.
  const initial = new Set(roots.map(owner));
  const workspaces = new Set(initial);
  for (const dir of workspaces)
    for (const edge of g.dependencies ?? []) {
      if (edge.to === dir) workspaces.add(edge.from);
    }
  return {
    roots,
    affected,
    dependentWorkspaces: [...workspaces].filter((d) => !initial.has(d)),
  };
}

export function summary(g) {
  const ids = new Map();
  function id(s) {
    if (!ids.has(s)) ids.set(s, "n" + ids.size);
    return ids.get(s);
  }
  function safe(s) {
    if (!/^[\w@./$-]+$/.test(s))
      throw Error("Unsupported graph label: " + JSON.stringify(s));
    return s;
  }
  const lines = [
    "# Project graph",
    "",
    "Generated by `pnpm graph:generate`. [Queries and limits](README.md)",
    "",
    "## Packages",
    "",
    "```mermaid",
    "flowchart LR",
  ];
  for (const p of g.packages)
    lines.push("  " + id(p.dir) + '["' + safe(p.name) + '"]');
  for (const edge of g.dependencies)
    lines.push("  " + id(edge.from) + " --> " + id(edge.to));
  lines.push(
    "```",
    "",
    "An arrow points from a consumer to its dependency. Development dependencies are included.",
    "",
    "## Coverage",
    "",
    "| Directory | Files | Imports | Calls | Routes | HTTP matches | Entities |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
  );
  for (const dir of [...new Set(g.files.map(owner))].sort()) {
    safe(dir);
    const counts = [g.files, g.imports, g.calls, g.routes, g.api, g.tables].map(
      (items) =>
        items.filter((x) => owner(x.file ?? x.from ?? x) === dir).length,
    );
    lines.push(
      "| [" + dir + "](../../" + dir + ") | " + counts.join(" | ") + " |",
    );
  }
  lines.push(
    "",
    "Cyclic import groups including types: " +
      g.cycles.length +
      ", without explicit type-only edges: " +
      g.valueCycles.length +
      ". Unresolved local imports: " +
      g.unresolved.length +
      ".",
  );
  if (g.valueCycles.length) {
    lines.push("", "### Groups without explicit type imports", "");
  }
  for (const group of g.valueCycles) {
    const links = group.map((file) => {
      const target = file
        .split("/")
        .map((part) =>
          encodeURIComponent(part)
            .replaceAll("(", "%28")
            .replaceAll(")", "%29"),
        )
        .join("/");
      const name = path.basename(file).replace(/[^a-z0-9._-]/gi, "_");
      return "[" + name + "](../../" + target + ")";
    });
    lines.push("- " + links.join(", "));
  }
  const pairs = new Map();
  for (const { from, to } of g.api) {
    const key = owner(from) + " " + owner(to);
    pairs.set(key, (pairs.get(key) ?? 0) + 1);
  }
  lines.push(
    "",
    "## Static HTTP matches",
    "",
    "The number on an arrow shows how many call sites match routes. Check actual delivery through the proxy and ingress.",
    "",
    "```mermaid",
    "flowchart LR",
  );
  for (const [pair, count] of pairs) {
    const [from, to] = pair.split(" ");
    lines.push(
      "  " +
        id(from) +
        '["' +
        safe(from) +
        '"] -->|' +
        count +
        "| " +
        id(to) +
        '["' +
        safe(to) +
        '"]',
    );
  }
  lines.push("```", "", "## TypeORM relations", "", "```mermaid", "flowchart LR");
  for (const t of g.tables)
    lines.push("  " + id(t.entity) + '["' + safe(t.table) + '"]');
  for (const r of g.relations)
    lines.push(
      "  " + id(r.entity) + " -->|" + safe(r.field) + "| " + id(r.target),
    );
  lines.push(
    "```",
    "",
    "The type and direction of a relation are available in `relations`. A decorator does not prove that a foreign key exists in a particular database.",
    "",
  );
  const signature = createHash("sha256")
    .update(JSON.stringify(g, (k, v) => (k === "line" ? undefined : v)))
    .digest("hex");
  lines.push("<!-- structure " + signature + " -->", "");
  return lines.join("\n");
}
export const summaryPath = "docs/graphs/overview.md";
export const jsonPath = "docs/graphs/code.json";
export function publish(g, check) {
  checkPaths([summaryPath, jsonPath]);
  const md = summary(g);
  if (check && (!existsSync(summaryPath) || read(summaryPath) !== md))
    throw Error("Graph overview is stale. Run pnpm docs:generate");
  if (!check) {
    mkdirSync("docs/graphs", { recursive: true });
    writeFileSync(summaryPath, md);
    writeFileSync(jsonPath, JSON.stringify(g) + "\n");
  }
  console.log(
    g.files.length +
      " files, " +
      g.calls.length +
      " calls, " +
      g.routes.length +
      " routes, " +
      g.api.length +
      " HTTP matches, " +
      g.valueCycles.length +
      " cyclic groups excluding type-only imports (" +
      g.cycles.length +
      " including types)",
  );
}

if (import.meta.main) {
  const [command, input, ...args] = process.argv.slice(2);
  const g = build();
  if (command === "focus") {
    if (!input)
      throw Error("Usage: pnpm graph:focus <symbol, path, route or table>");
    const query = input.replaceAll("\\", "/").toLowerCase();
    const result = {};
    for (const key of [
      "tables",
      "relations",
      "routes",
      "api",
      "calls",
      "imports",
      "cycles",
    ]) {
      const items = g[key].filter((item) =>
        Object.values(item).some(
          (value) =>
            typeof value === "string" && value.toLowerCase().includes(query),
        ),
      );
      if (items.length)
        result[key] = {
          count: items.length,
          items: args.includes("--json") ? items : items.slice(0, 3),
        };
    }
    if (!Object.keys(result).length) throw Error("No matches: " + input);
    console.log(JSON.stringify(result, null, args.includes("--json") ? 0 : 2));
  } else if (command === "impact") {
    if (!input)
      throw Error("Usage: pnpm graph:impact <file-or-directory> [--json]");
    const result = impact(g, input);
    if (args.includes("--json")) console.log(JSON.stringify(result));
    else {
      console.log(
        result.roots.length +
          " sources, " +
          result.affected.length +
          " consumers (depth, path)",
      );
      if (result.dependentWorkspaces.length)
        console.log(
          "Workspace consumers:",
          result.dependentWorkspaces.join(", "),
        );
      for (const { depth, file } of result.affected.slice(0, 20))
        console.log(depth, file);
      if (result.affected.length > 20)
        console.log("Use --json for the full list.");
    }
  } else if (command === "boundaries") {
    const errors = boundaries(g);
    if (errors.length) throw Error(errors.join("\n"));
    console.log("Workspace boundaries OK");
  } else if (command === "generate" || command === "check")
    publish(g, command === "check");
  else throw Error("Unknown graph command");
}
