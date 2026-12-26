import { parseMarkdown, type Block, type Inline } from "./markdown-parser.ts";

const escape = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const mono = "font-family:Consolas,monospace;font-size:10pt";
const edge = "border:1px solid #c8c8c8;padding:4px 8px";
const tags = {
  strong: "b",
  em: "i",
  strike: "s",
  mark: "mark",
  sup: "sup",
  sub: "sub",
  kbd: "kbd",
  u: "u",
} as const;

function inlineHtml(nodes: readonly Inline[]): string {
  return nodes
    .map((node) => {
      switch (node.kind) {
        case "text":
          return escape(node.text).replaceAll("\n", "<br>");
        case "code":
          return `<code style="${mono}">${escape(node.text)}</code>`;
        case "math":
          return escape(node.display ? `$$${node.tex}$$` : `$${node.tex}$`);
        case "link":
          return `<a href="${escape(node.href)}">${inlineHtml(node.children)}</a>`;
        case "image":
          return `<a href="${escape(node.href)}">${escape(node.alt || node.href)}</a>`;
        case "break":
          return "<br>";
        case "note":
          return `<sup>${escape(node.id)}</sup>`;
        default:
          return `<${tags[node.kind]}>${inlineHtml(node.children)}</${tags[node.kind]}>`;
      }
    })
    .join("");
}

function table(
  head: readonly string[],
  rows: readonly (readonly string[])[],
  sides: readonly string[],
) {
  const cells = (row: readonly string[], tag: "th" | "td") =>
    `<tr>${row
      .map(
        (cell, column) =>
          `<${tag} style="${edge};text-align:${sides[column] ?? "left"}">${cell}</${tag}>`,
      )
      .join("")}</tr>`;
  return `<table style="border-collapse:collapse">${cells(head, "th")}${rows
    .map((row) => cells(row, "td"))
    .join("")}</table>`;
}

export const tableHtml = (
  rows: readonly (readonly string[])[],
  sides: readonly string[],
) => {
  const [head, ...body] = rows.map((row) => row.map(escape));
  return table(head, body, sides);
};

function blockHtml(block: Block): string {
  switch (block.kind) {
    case "paragraph":
      return `<p>${inlineHtml(block.children)}</p>`;
    case "heading":
      return `<h${block.level}>${inlineHtml(block.children)}</h${block.level}>`;
    case "code":
      return block.language.startsWith("genyxo-")
        ? ""
        : `<pre style="${mono}">${escape(block.text)}</pre>`;
    case "math":
      return `<p>${escape(`$$${block.tex}$$`)}</p>`;
    case "quote":
      return `<blockquote>${blocksHtml(block.blocks)}</blockquote>`;
    case "callout":
    case "details": {
      const title = block.kind === "callout" ? block.title : block.summary;
      return `<blockquote>${title.length ? `<p><b>${inlineHtml(title)}</b></p>` : ""}${blocksHtml(block.blocks)}</blockquote>`;
    }
    case "note":
      return `<p><sup>${escape(block.id)}</sup> ${blocksHtml(block.blocks).replace(/^<p>|<\/p>$/g, "")}</p>`;
    case "list": {
      const tag = block.ordered ? "ol" : "ul";
      const items = block.items.map(({ checked, blocks }) => {
        const mark = checked === null ? "" : checked ? "☑ " : "☐ ";
        const [first, ...rest] = blocks;
        const lead =
          first?.kind === "paragraph"
            ? inlineHtml(first.children)
            : first
              ? blockHtml(first)
              : "";
        return `<li>${mark}${lead}${blocksHtml(rest)}</li>`;
      });
      return `<${tag}${block.ordered ? ` start="${block.start}"` : ""}>${items.join("")}</${tag}>`;
    }
    case "table":
      return table(
        block.head.map(inlineHtml),
        block.rows.map((row) => row.map(inlineHtml)),
        block.align.map((side) => side ?? "left"),
      );
    case "rule":
      return "<hr>";
  }
}

const blocksHtml = (blocks: readonly Block[]) => blocks.map(blockHtml).join("");

export const richHtml = (source: string) => blocksHtml(parseMarkdown(source));

export async function copyRich(text: string, html: string) {
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/plain": new Blob([text], { type: "text/plain" }),
        "text/html": new Blob([html], { type: "text/html" }),
      }),
    ]);
  } catch {
    await navigator.clipboard.writeText(text);
  }
}
