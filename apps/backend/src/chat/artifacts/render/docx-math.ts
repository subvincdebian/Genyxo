import { isBig, isLimit, type MathNode } from "./math-tree";

export const escapeXml = (text: string) =>
  text
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const FONT = `<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math" w:cs="Cambria Math"/></w:rPr>`;
const run = (text: string, style: "p" | "i" | "b", extra = "") =>
  text
    ? `<m:r><m:rPr>${extra}<m:sty m:val="${style}"/></m:rPr>${FONT}<m:t xml:space="preserve">${escapeXml(text)}</m:t></m:r>`
    : "";
const box = (name: string, content: string) =>
  `<m:${name}>${content}</m:${name}>`;
const value = (name: string, text: string) =>
  `<m:${name} m:val="${escapeXml(text)}"/>`;
const scripts: Readonly<Record<string, string>> = {
  "double-struck": "double-struck",
  script: "script",
  fraktur: "fraktur",
};
const accents: Readonly<Record<string, string>> = {
  "^": "\u0302",
  "~": "\u0303",
  "˙": "\u0307",
  "¨": "\u0308",
  "⃗": "\u20d7",
  "→": "\u20d7",
  ˉ: "\u0304",
};

function token(node: MathNode): string {
  const text = node.text.replace(/[\u2061-\u2064]/g, "");
  if (node.tag === "mtext")
    return run(text, "p", `<m:nor/>`).replace(`<m:sty m:val="p"/>`, "");
  const variant = node.attributes.mathvariant ?? "";
  const script = scripts[variant];
  return run(
    text,
    variant.includes("bold")
      ? "b"
      : node.tag === "mi" && !variant && [...text].length === 1
        ? "i"
        : "p",
    script ? value("scr", script) : "",
  );
}

function nary(
  symbol: string,
  under: MathNode | undefined,
  over: MathNode | undefined,
  sides: boolean,
  body: string,
) {
  return box(
    "nary",
    `<m:naryPr>${value("chr", symbol)}${value("limLoc", sides ? "subSup" : "undOvr")}${under ? "" : value("subHide", "1")}${over ? "" : value("supHide", "1")}</m:naryPr>${box("sub", one(under))}${box("sup", one(over))}${box("e", body)}`,
  );
}

const one = (node: MathNode | undefined) => (node ? row([node]) : "");

function row(nodes: readonly MathNode[]): string {
  let out = "";
  for (let at = 0; at < nodes.length; at += 1) {
    const node = nodes[at];
    const [base, second, third] = node.children;
    if (
      ["msub", "msup", "msubsup", "munder", "mover", "munderover"].includes(
        node.tag,
      ) &&
      isBig(base)
    ) {
      const upper = node.tag === "msup" || node.tag === "mover";
      const next = nodes[at + 1];
      out += nary(
        base.text,
        upper ? undefined : second,
        upper ? second : third,
        node.tag.startsWith("ms") || !isLimit(base),
        one(next),
      );
      at += 1;
    } else if (isBig(node)) {
      out += nary(node.text, undefined, undefined, true, one(nodes[at + 1]));
      at += 1;
    } else out += convert(node);
  }
  return out;
}

function fenced(node: MathNode): string | null {
  const [first, ...rest] = node.children;
  if (first?.tag !== "mo" || first.attributes.fence !== "true") return null;
  const last = rest.at(-1);
  const closed = last?.tag === "mo" && last.attributes.fence === "true";
  return box(
    "d",
    `<m:dPr>${value("begChr", first.text)}${value("endChr", closed ? last.text : "")}${value("grow", "1")}</m:dPr>${box("e", row(closed ? rest.slice(0, -1) : rest))}`,
  );
}

function convert(node: MathNode): string {
  const [first, second, third] = node.children;
  switch (node.tag) {
    case "mi":
    case "mn":
    case "mo":
    case "mtext":
      return token(node);
    case "mspace":
      return run("\u2003", "p");
    case "mrow":
      return fenced(node) ?? row(node.children);
    case "mfrac":
      return box(
        "f",
        `${node.attributes.linethickness?.startsWith("0") ? `<m:fPr>${value("type", "noBar")}</m:fPr>` : ""}${box("num", one(first))}${box("den", one(second))}`,
      );
    case "msqrt":
      return box(
        "rad",
        `<m:radPr>${value("degHide", "1")}</m:radPr><m:deg/>${box("e", row(node.children))}`,
      );
    case "mroot":
      return box("rad", `${box("deg", one(second))}${box("e", one(first))}`);
    case "msup":
      return box("sSup", `${box("e", one(first))}${box("sup", one(second))}`);
    case "msub":
      return box("sSub", `${box("e", one(first))}${box("sub", one(second))}`);
    case "msubsup":
      return box(
        "sSubSup",
        `${box("e", one(first))}${box("sub", one(second))}${box("sup", one(third))}`,
      );
    case "mover": {
      if (second?.text === "‾" || second?.text === "―")
        return box(
          "bar",
          `<m:barPr>${value("pos", "top")}</m:barPr>${box("e", one(first))}`,
        );
      const accent = accents[second?.text ?? ""];
      return accent && node.attributes.accent === "true"
        ? box(
            "acc",
            `<m:accPr>${value("chr", accent)}</m:accPr>${box("e", one(first))}`,
          )
        : box("limUpp", `${box("e", one(first))}${box("lim", one(second))}`);
    }
    case "munder":
      return box("limLow", `${box("e", one(first))}${box("lim", one(second))}`);
    case "munderover":
      return box(
        "limUpp",
        `${box("e", box("limLow", `${box("e", one(first))}${box("lim", one(second))}`))}${box("lim", one(third))}`,
      );
    case "mtable":
      return box(
        "m",
        node.children
          .map((line) =>
            box(
              "mr",
              line.children
                .map((cell) => box("e", row(cell.children)))
                .join(""),
            ),
          )
          .join(""),
      );
    default:
      return row(node.children);
  }
}

export const wordMath = (node: MathNode, display: boolean) => {
  const formula = `<m:oMath>${convert(node)}</m:oMath>`;
  return display ? `<m:oMathPara>${formula}</m:oMathPara>` : formula;
};
