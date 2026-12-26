import { fromMarkdown } from "mdast-util-from-markdown";
import { posix as path } from "node:path";
import { readFileSync } from "node:fs";
import { inventory, build, publish, boundaries } from "./graph.mjs";

const text = (file) => readFileSync(file, "utf8").replaceAll("\r\n", "\n");
function walk(node, callback) {
  callback(node);
  for (const child of node.children ?? []) walk(child, callback);
}
function slug(heading) {
  return heading
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, "")
    .replaceAll(" ", "-");
}
export function checkLinks(files, read = text) {
  const known = new Set(files);
  const headings = new Map(),
    links = [],
    errors = [];
  for (const file of files) {
    for (
      let dir = path.dirname(file);
      dir !== "." && dir !== "/";
      dir = path.dirname(dir)
    )
      known.add(dir);
    if (!file.endsWith(".md") || file.startsWith(".agents/skills/")) continue;
    const ids = new Set();
    headings.set(file, ids);
    walk(fromMarkdown(read(file)), (node) => {
      if (node.type === "heading") {
        let title = "";
        walk(node, (c) => {
          if (["text", "inlineCode"].includes(c.type)) title += c.value;
        });
        const base = slug(title);
        let id = base;
        for (let n = 1; ids.has(id); n++) id = base + "-" + n;
        ids.add(id);
      }
      if (
        ["link", "image", "definition"].includes(node.type) &&
        !/^(https?:|mailto:|tel:)/i.test(node.url)
      ) {
        links.push({ file, url: node.url, line: node.position.start.line });
      }
    });
  }
  for (const { file, url, line } of links) {
    const [address, hash] = url.split("#");
    try {
      const pathname = decodeURIComponent(address.split("?")[0]);
      const dest = pathname
        ? path.join(path.dirname(file), pathname).replace(/\/$/, "")
        : file;
      if (
        !known.has(dest) ||
        (hash &&
          headings.has(dest) &&
          !headings.get(dest).has(decodeURIComponent(hash)))
      )
        errors.push(file + ":" + line + " invalid link " + url);
    } catch {
      errors.push(file + ":" + line + " malformed URL");
    }
  }
  return { errors, count: links.length, documents: headings.size };
}

export function coverage(files, read = text) {
  const errors = [];
  const owners = new Set(
    files
      .filter((f) => /^(apps|packages)\/[^/]+\//.test(f))
      .map((f) => f.split("/").slice(0, 2).join("/")),
  );
  for (const file of [
    "AGENTS.md",
    "CLAUDE.md",
    "docs/README.md",
    "docs/agents/task-routing.md",
    "docs/graphs/README.md",
    "docs/graphs/overview.md",
    ...[...owners].map((dir) => dir + "/AGENTS.md"),
  ]) {
    if (!files.includes(file) || !read(file).trim())
      errors.push("Missing " + file);
  }
  if (files.includes("CLAUDE.md") && read("CLAUDE.md").trim() !== "@AGENTS.md")
    errors.push("CLAUDE.md must import the shared rules");
  for (const [prefix, index] of [
    ["apps/", "docs/architecture/services.md"],
    ["apps/backend/src/", "docs/domains/README.md"],
  ]) {
    if (!files.includes(index)) {
      errors.push("Missing " + index);
      continue;
    }
    const links = new Set();
    walk(fromMarkdown(read(index)), (node) => {
      if (node.type === "link")
        links.add(path.join(path.dirname(index), node.url).replace(/\/$/, ""));
    });
    const dirs = new Set(
      files
        .filter(
          (f) => f.startsWith(prefix) && f.slice(prefix.length).includes("/"),
        )
        .map((f) => prefix + f.slice(prefix.length).split("/")[0]),
    );
    for (const dir of dirs)
      if (!links.has(dir)) errors.push(index + " missing " + dir);
  }
  return errors;
}

if (import.meta.main) {
  const command = process.argv[2];
  if (command === "generate") publish(build(), false);
  else if (!["links", "check"].includes(command))
    throw Error("Expected links, check or generate");
  const files = inventory();
  const { errors, count, documents } = checkLinks(files);
  console.log(documents + " Markdown files, " + count + " local links");
  if (command !== "links") errors.push(...coverage(files));
  if (errors.length) throw Error(errors.join("\n"));
  if (command === "check") {
    const graph = build(files);
    const problems = boundaries(graph);
    if (problems.length) throw Error(problems.join("\n"));
    publish(graph, true);
  }
}
