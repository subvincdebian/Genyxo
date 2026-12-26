import katex from "katex";

export type MathNode = Readonly<{
  tag: string;
  attributes: Readonly<Record<string, string>>;
  children: readonly MathNode[];
  text: string;
}>;

const TOKEN = /<(\/)?([a-z]+)((?:\s+[a-z:-]+="[^"]*")*)\s*(\/)?>|([^<]+)/gi;
const decode = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, "\u00a0")
    .replace(/&amp;/g, "&");

type Draft = {
  tag: string;
  attributes: Record<string, string>;
  children: Draft[];
  text: string;
};

function readMarkup(source: string): Draft {
  const root: Draft = { tag: "root", attributes: {}, children: [], text: "" };
  const open = [root];
  for (const [, closing, tag, attributes, single, text] of source.matchAll(
    TOKEN,
  )) {
    const parent = open[open.length - 1];
    if (text !== undefined) parent.text += decode(text);
    else if (closing) {
      if (open.length > 1) open.pop();
    } else {
      const node: Draft = {
        tag: tag.toLowerCase(),
        attributes: Object.fromEntries(
          [...(attributes ?? "").matchAll(/([a-z:-]+)="([^"]*)"/gi)].map(
            ([, name, value]) => [name.toLowerCase(), decode(value)],
          ),
        ),
        children: [],
        text: "",
      };
      parent.children.push(node);
      if (!single) open.push(node);
    }
  }
  return root;
}

const seek = (node: Draft, tag: string): Draft | null => {
  if (node.tag === tag) return node;
  for (const child of node.children) {
    const found = seek(child, tag);
    if (found) return found;
  }
  return null;
};

export function readMath(tex: string, display: boolean): MathNode | null {
  if (tex.length > 4_000) return null;
  try {
    const semantics = seek(
      readMarkup(
        katex.renderToString(tex, {
          output: "mathml",
          displayMode: display,
          throwOnError: true,
          strict: false,
          trust: false,
          maxExpand: 400,
          maxSize: 20,
        }),
      ),
      "semantics",
    );
    return semantics?.children[0] ?? null;
  } catch {
    return null;
  }
}

export const isBig = (node: MathNode | undefined): boolean =>
  node?.tag === "mo" && /^[∑∏∐∫∬∭∮⋃⋂⨁⨂⋁⋀]$/u.test(node.text);
export const isLimit = (node: MathNode | undefined): boolean =>
  isBig(node) && !/^[∫∬∭∮]$/u.test(node?.text ?? "");
