import {
  parseInline,
  parseMarkdown,
  splitBlocks,
  type Block,
  type Inline,
} from "./markdown-parser.ts";

export type DocTools = Readonly<{
  image: (url: string) => Promise<string>;
  math: (tex: string, node: HTMLElement, display: boolean) => void;
}>;

const PLACED = /^\s*<(p|h[1-6]|div|center)\b([^>]*)>([\s\S]*?)<\/\1>\s*$/i;
const PLACED_START = /^\s*<(p|h[1-6]|div|center)\b[^>]*>/i;
const PAGE =
  /^\s*(?:\\pagebreak|\\newpage|<div[^>]*page-break[^>]*>\s*<\/div>)\s*$/i;
const IMAGE = /^\s*!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)\s*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

export type DocPart =
  | Readonly<{ kind: "text"; source: string }>
  | Readonly<{ kind: "page" }>
  | Readonly<{ kind: "image"; url: string; alt: string }>
  | Readonly<{
      kind: "placed";
      level: number | null;
      align: "left" | "center" | "right";
      source: string;
    }>;

export function splitDocument(source: string): readonly DocPart[] {
  const parts: DocPart[] = [];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  let kept: string[] = [];
  let fence = "";
  const flush = () => {
    if (kept.some((line) => line.trim()))
      parts.push({ kind: "text", source: kept.join("\n") });
    kept = [];
  };
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at];
    const mark = FENCE.exec(line)?.[1];
    if (fence || mark) {
      if (!fence) fence = mark ?? "";
      else if (mark && line.trim().startsWith(fence)) fence = "";
      kept.push(line);
      continue;
    }
    if (PAGE.test(line)) {
      flush();
      parts.push({ kind: "page" });
      continue;
    }
    const image = IMAGE.exec(line);
    if (image) {
      flush();
      parts.push({ kind: "image", alt: image[1], url: image[2] });
      continue;
    }
    if (PLACED_START.test(line)) {
      let end = at;
      let whole = line;
      while (!PLACED.test(whole) && end + 1 < lines.length && end - at < 60)
        whole += `\n${lines[(end += 1)]}`;
      const match = PLACED.exec(whole);
      if (match) {
        flush();
        const tag = match[1].toLowerCase();
        const align =
          tag === "center"
            ? "center"
            : /(?:align\s*=\s*["']?|text-align\s*:\s*)(center|right)/i
                .exec(match[2])?.[1]
                .toLowerCase();
        parts.push({
          kind: "placed",
          level: tag.startsWith("h") ? Number(tag[1]) : null,
          align: align === "center" || align === "right" ? align : "left",
          source: match[3].trim().replace(/\s*\n\s*/g, "<br>"),
        });
        at = end;
        continue;
      }
    }
    kept.push(line);
  }
  flush();
  return parts;
}

const make = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  children: readonly Node[] = [],
  data: Readonly<Record<string, string | null>> = {},
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  element.append(...children);
  for (const [name, value] of Object.entries(data))
    if (value) element.dataset[name] = value;
  return element;
};
const filled = <T extends HTMLElement>(element: T): T => {
  if (!element.childNodes.length) element.append(document.createElement("br"));
  return element;
};

export function mathNode(
  tex: string,
  display: boolean,
  tools: DocTools,
): HTMLElement {
  const node = make(display ? "div" : "span");
  node.dataset.tex = tex;
  node.contentEditable = "false";
  node.className = display ? "gx-doc-formula" : "gx-doc-math";
  tools.math(tex, node, display);
  return node;
}

export function imageNode(url: string, alt: string, tools: DocTools) {
  const picture = document.createElement("img");
  picture.alt = alt;
  picture.draggable = false;
  const node = make("figure", [picture], { image: url, alt });
  node.contentEditable = "false";
  node.dataset.state = "loading";
  const source = url.startsWith("data:image/")
    ? Promise.resolve(url)
    : tools.image(url);
  source.then(
    (data) => {
      picture.src = data;
      node.dataset.state = "ready";
    },
    () => {
      node.dataset.state = "missing";
    },
  );
  return node;
}

export function pageNode() {
  const node = make("hr", [], { page: "break" });
  node.contentEditable = "false";
  return node;
}

const inlineTags = {
  strong: "b",
  em: "i",
  strike: "s",
  mark: "span",
  kbd: "code",
  sup: "sup",
  sub: "sub",
  u: "u",
} as const;

export function inlineNodes(nodes: readonly Inline[], tools: DocTools): Node[] {
  return nodes.map((node) => {
    switch (node.kind) {
      case "text":
        return document.createTextNode(node.text.replace(/\n/g, " "));
      case "code":
        return make("code", [document.createTextNode(node.text)]);
      case "math":
        return mathNode(node.tex, false, tools);
      case "link": {
        const link = make("a", inlineNodes(node.children, tools));
        link.href = node.href;
        return link;
      }
      case "image":
        return document.createTextNode(node.alt);
      case "note":
        return document.createTextNode("");
      case "break":
        return document.createElement("br");
      default:
        return make(inlineTags[node.kind], inlineNodes(node.children, tools));
    }
  });
}

const headingTag = (level: number) =>
  (["h1", "h2", "h3", "h4", "h5", "h6"] as const)[level - 1] ?? "h6";

function blockNodes(blocks: readonly Block[], tools: DocTools): Node[] {
  const inline = (nodes: readonly Inline[]) => inlineNodes(nodes, tools);
  return blocks.flatMap((block): Node[] => {
    switch (block.kind) {
      case "paragraph":
        return [filled(make("p", inline(block.children)))];
      case "heading":
        return [filled(make(headingTag(block.level), inline(block.children)))];
      case "code":
        return block.language === "math"
          ? [mathNode(block.text, true, tools)]
          : [
              make(
                "pre",
                [
                  filled(
                    make(
                      "code",
                      block.text ? [document.createTextNode(block.text)] : [],
                    ),
                  ),
                ],
                { language: block.language },
              ),
            ];
      case "math":
        return [mathNode(block.tex, true, tools)];
      case "quote":
        return [make("blockquote", blockNodes(block.blocks, tools))];
      case "callout":
        return [
          make("blockquote", [
            ...(block.title.length
              ? [make("p", [make("b", inline(block.title))])]
              : []),
            ...blockNodes(block.blocks, tools),
          ]),
        ];
      case "details":
        return [
          make("p", [make("b", inline(block.summary))]),
          ...blockNodes(block.blocks, tools),
        ];
      case "note":
        return blockNodes(block.blocks, tools);
      case "list": {
        const list = make(
          block.ordered ? "ol" : "ul",
          block.items.map((item) => {
            const [first, ...rest] = item.blocks;
            const children =
              first?.kind === "paragraph"
                ? [...inline(first.children), ...blockNodes(rest, tools)]
                : blockNodes(item.blocks, tools);
            return filled(
              make("li", children, {
                task:
                  item.checked === null ? null : item.checked ? "done" : "open",
              }),
            );
          }),
        );
        if (list instanceof HTMLOListElement && block.start !== 1)
          list.start = block.start;
        return [list];
      }
      case "table":
        return [
          tableNode(
            [block.head, ...block.rows].map((row) => row.map(inline)),
            block.align,
          ),
        ];
      case "rule":
        return [make("hr")];
    }
  });
}

export function tableNode(
  rows: readonly (readonly (readonly Node[])[])[],
  align: readonly (string | null)[] = [],
) {
  const width = rows[0]?.length ?? 0;
  return make("table", [
    make(
      "tbody",
      rows.map((row, index) =>
        make(
          "tr",
          Array.from({ length: width }, (_cell, at) =>
            filled(
              make(index ? "td" : "th", row[at] ?? [], {
                align: align[at] === "left" ? null : (align[at] ?? null),
              }),
            ),
          ),
        ),
      ),
    ),
  ]);
}

export function documentNodes(source: string, tools: DocTools): Node[] {
  const nodes = splitDocument(source).flatMap((part): Node[] => {
    if (part.kind === "page") return [pageNode()];
    if (part.kind === "image") return [imageNode(part.url, part.alt, tools)];
    if (part.kind === "placed")
      return [
        filled(
          make(
            part.level ? headingTag(part.level) : "p",
            inlineNodes(parseInline(part.source), tools),
            { align: part.align === "left" ? null : part.align },
          ),
        ),
      ];
    return splitBlocks(part.source).flatMap((block) =>
      blockNodes(parseMarkdown(block), tools),
    );
  });
  return nodes.length ? nodes : [filled(make("p"))];
}

const MARKUP = /[\\`*_[\]<>$~^=]/g;
const plainRead = (nodes: readonly Inline[], source: string) =>
  nodes.every((node) => node.kind === "text" || node.kind === "link") &&
  nodes
    .map((node) =>
      node.kind === "text"
        ? node.text
        : node.kind === "link"
          ? node.children
              .map((item) => ("text" in item ? item.text : ""))
              .join("")
          : "",
    )
    .join("") === source;

export const escapeText = (value: string): string =>
  MARKUP.test(value) && !plainRead(parseInline(value), value)
    ? value.replace(MARKUP, "\\$&")
    : value;

const escapeStart = (line: string) =>
  line
    .replace(/^(\s*)([#>|+-]|\*(?!\*))(?=\s|$|[|])/, "$1\\$2")
    .replace(/^(\s*\d{1,9})([.)])(?=\s)/, "$1\\$2")
    .replace(/^(\s*)(-{3,}|_{3,})\s*$/, "$1\\$2");

const wrap = (mark: string, text: string) => {
  const inner = text.trim();
  if (!inner) return text;
  const at = text.indexOf(inner);
  return `${text.slice(0, at)}${mark}${inner}${mark}${text.slice(at + inner.length)}`;
};
const tagged = (tag: string, text: string) =>
  text.trim() ? `<${tag}>${text}</${tag}>` : text;

const isBlock = (node: Node): node is HTMLElement =>
  node instanceof HTMLElement &&
  /^(?:P|H[1-6]|UL|OL|BLOCKQUOTE|PRE|TABLE|HR|FIGURE|DIV)$/.test(node.tagName);

export function inlineMarkdown(nodes: Iterable<Node>): string {
  let out = "";
  for (const node of nodes) {
    if (node instanceof Text) {
      out += escapeText(
        node.data.replace(/[\n\u200b]/g, "").replace(/\u00a0/g, " "),
      );
      continue;
    }
    if (!(node instanceof HTMLElement)) continue;
    const { tex } = node.dataset;
    if (tex !== undefined) {
      if (tex.trim()) out += `$${tex}$`;
      continue;
    }
    const inner = () => inlineMarkdown(node.childNodes);
    switch (node.tagName) {
      case "BR":
        out += "<br>";
        break;
      case "B":
      case "STRONG":
        out += wrap("**", inner());
        break;
      case "I":
      case "EM":
        out += wrap("*", inner());
        break;
      case "S":
      case "STRIKE":
      case "DEL":
        out += wrap("~~", inner());
        break;
      case "U":
      case "SUP":
      case "SUB":
        out += tagged(node.tagName.toLowerCase(), inner());
        break;
      case "CODE": {
        const code = node.textContent ?? "";
        out += code.trim()
          ? code.includes("`")
            ? `\`\` ${code} \`\``
            : `\`${code}\``
          : "";
        break;
      }
      case "A": {
        const href = node.getAttribute("href") ?? "";
        out += href.startsWith("https://")
          ? `[${inner()}](${href.replace(/[()\s]/g, encodeURIComponent)})`
          : inner();
        break;
      }
      default:
        out += inner();
    }
  }
  return out;
}

const lineOf = (nodes: Iterable<Node>) =>
  inlineMarkdown(nodes)
    .replace(/(?:<br>\s*)+$/, "")
    .trim();
const indent = (text: string, by: string) =>
  text.replace(/\n(?=[^\n])/g, `\n${by}`);

function listMarkdown(list: HTMLElement): string {
  const ordered = list.tagName === "OL";
  let number = list instanceof HTMLOListElement ? list.start : 1;
  const items: string[] = [];
  for (const item of list.children) {
    if (item instanceof HTMLElement && /^[UO]L$/.test(item.tagName)) {
      const last = items.length - 1;
      const nested = indent(`\n${listMarkdown(item)}`, "   ");
      if (last >= 0) items[last] += nested;
      else items.push(listMarkdown(item));
      continue;
    }
    if (!(item instanceof HTMLElement)) continue;
    const mark = ordered ? `${number}. ` : "- ";
    number += 1;
    const lead: Node[] = [];
    const rest: HTMLElement[] = [];
    for (const child of item.childNodes)
      if (isBlock(child)) rest.push(child);
      else if (!rest.length) lead.push(child);
    let head = lineOf(lead);
    if (!head && rest[0]?.tagName === "P")
      head = lineOf(rest.shift()?.childNodes ?? []);
    const { task } = item.dataset;
    const box = task ? `[${task === "done" ? "x" : " "}] ` : "";
    const body = rest
      .map((node) =>
        /^[UO]L$/.test(node.tagName)
          ? `\n${listMarkdown(node)}`
          : `\n\n${blockMarkdown(node)}`,
      )
      .join("");
    items.push(
      mark + box + escapeStart(head) + indent(body, " ".repeat(mark.length)),
    );
  }
  return items.join("\n");
}

function tableMarkdown(table: HTMLElement): string {
  const rows = [...table.querySelectorAll("tr")].map((row) => [
    ...row.querySelectorAll<HTMLElement>("th,td"),
  ]);
  const width = Math.max(0, ...rows.map((row) => row.length));
  if (!width) return "";
  const line = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
  const text = (row: readonly HTMLElement[]) =>
    line(
      Array.from({ length: width }, (_cell, at) =>
        lineOf(row[at]?.childNodes ?? []).replace(/(?<!\\)\|/g, "\\|"),
      ),
    );
  const marks = Array.from({ length: width }, (_cell, at) => {
    const align = rows[0][at]?.dataset.align;
    return align === "center" ? ":---:" : align === "right" ? "---:" : "---";
  });
  const [head, ...body] = rows.map(text);
  return [head, line(marks), ...body].join("\n");
}

function blockMarkdown(node: HTMLElement): string {
  const { align, tex, image, alt } = node.dataset;
  if (tex !== undefined) return tex.trim() ? `$$\n${tex}\n$$` : "";
  if (image) return `![${(alt ?? "").replace(/[[\]\n]/g, " ")}](${image})`;
  switch (node.tagName) {
    case "HR":
      return node.dataset.page ? "\\pagebreak" : "---";
    case "UL":
    case "OL":
      return listMarkdown(node);
    case "TABLE":
      return tableMarkdown(node);
    case "PRE": {
      const code = (node.innerText || node.textContent || "").replace(
        /\n$/,
        "",
      );
      const mark = code.includes("```") ? "~~~~" : "```";
      return `${mark}${node.dataset.language ?? ""}\n${code}\n${mark}`;
    }
    case "BLOCKQUOTE":
      return childrenMarkdown(node)
        .split("\n")
        .map((line) => (line ? `> ${line}` : ">"))
        .join("\n");
    case "DIV":
      if ([...node.childNodes].some(isBlock)) return childrenMarkdown(node);
  }
  const line = lineOf(node.childNodes);
  const level = /^H([1-6])$/.exec(node.tagName)?.[1];
  if (!line) return "";
  if (align === "center" || align === "right") {
    const tag = level ? `h${level}` : "p";
    return `<${tag} align="${align}">${line}</${tag}>`;
  }
  return level ? `${"#".repeat(Number(level))} ${line}` : escapeStart(line);
}

function childrenMarkdown(root: Node): string {
  const blocks: string[] = [];
  let loose: Node[] = [];
  const flush = () => {
    const line = lineOf(loose);
    loose = [];
    if (line) blocks.push(escapeStart(line));
  };
  for (const node of root.childNodes)
    if (isBlock(node)) {
      flush();
      const text = blockMarkdown(node);
      if (text) blocks.push(text);
    } else loose.push(node);
  flush();
  return blocks.join("\n\n");
}

export const documentMarkdown = (root: Node): string => childrenMarkdown(root);
