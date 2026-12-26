// Mathematics in answers, rendered with KaTeX.
//
// Formulas are taken out of the Markdown before it is parsed (Markdown would
// eat their backslashes, underscores and asterisks, and pipes would split
// tables), replaced by plain tokens, and put back as KaTeX after parsing.
// Code blocks and inline code are left exactly as written. A formula KaTeX
// cannot parse is shown as its LaTeX source, never as a broken answer.
//
// KaTeX (with mhchem for chemistry) loads on the first answer that has a
// formula, so chats without mathematics never download it.
import type Katex from "katex";

let katex: typeof Katex | null = null;
let loading: Promise<void> | null = null;

/** Loads KaTeX once; resolves when formulas can be rendered. */
export function loadMath() {
  loading ??= import("katex").then(async (module) => {
    await import("katex/contrib/mhchem");
    katex = module.default;
  });
  return loading;
}

export type MathSegment = { tex: string; display: boolean; pending?: boolean };

/** Tokens survive Markdown untouched: letters and digits only. */
const token = (index: number) => `GXMATH${index}Z`;
const TOKEN = /GXMATH(\d+)Z/g;

/** Environments that are display math on their own, without $$. */
const ENVIRONMENTS =
  "equation|equation\\*|align|align\\*|aligned|alignat|alignat\\*|alignedat|gather|gather\\*|gathered|multline|multline\\*|split|cases|dcases|rcases|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix|array|subarray|CD";
const BEGIN = new RegExp(`^\\\\begin\\{(${ENVIRONMENTS})\\}`);

const isSpace = (character: string | undefined) => !character || /\s/.test(character);

/** Index of `close` at or after `from`, skipping escaped characters; -1 if none. */
function findClose(text: string, close: string, from: number, sameParagraph = false) {
  for (let index = from; index <= text.length - close.length; index++) {
    if (text.startsWith(close, index)) return index;
    if (text[index] === "\\") {
      index++;
      continue;
    }
    if (sameParagraph && text[index] === "\n" && text[index + 1] === "\n") return -1;
  }
  return -1;
}

/** Whether an indented line belongs to the list item above it (else indent would make it code). */
function insideListItem(text: string, index: number, indent: number) {
  if (!indent) return false;
  const lines = text.slice(0, index).split("\n").slice(0, -1).reverse();
  for (const line of lines) {
    if (!line.trim()) continue;
    const own = /^[ \t]*/.exec(line)![0].length;
    if (own < indent) return /^[ \t]*([-*+]|\d{1,9}[.)])[ \t]/.test(line);
  }
  return false;
}

/**
 * Splits Markdown into text with tokens and the formulas they stand for.
 * `streaming` treats an unclosed display formula at the end as still coming.
 */
export function extractMath(markdown: string, options: { streaming?: boolean } = {}) {
  const segments: MathSegment[] = [];
  let out = "";
  let index = 0;
  const text = markdown;
  const add = (segment: MathSegment) => {
    segments.push(segment);
    const mark = token(segments.length - 1);
    if (!segment.display) return mark;
    // A display formula that starts its line stands as its own paragraph, at
    // the line's indent so it stays inside a list item. Within a line of text
    // it renders as a block inside that paragraph.
    const indent = text.slice(text.lastIndexOf("\n", index - 1) + 1, index);
    if (!/^[ \t]*$/.test(indent)) return mark;
    return `\n\n${insideListItem(text, index, indent.length) ? indent : ""}${mark}\n\n`;
  };
  while (index < text.length) {
    const rest = text.slice(index);
    const lineStart = index === 0 || text[index - 1] === "\n";
    // Fenced code: copied verbatim to its closing fence.
    const fence = lineStart ? /^( {0,3})(`{3,}|~{3,})[^\n]*\n?/.exec(rest) : null;
    if (fence) {
      const marker = fence[2];
      const closing = new RegExp(`\\n {0,3}${marker[0]}{${marker.length},}[ \\t]*(?=\\n|$)`).exec(rest.slice(fence[0].length - 1));
      const end = closing ? fence[0].length - 1 + closing.index + closing[0].length : rest.length;
      out += rest.slice(0, end);
      index += end;
      continue;
    }
    const character = text[index];
    // Inline code: copied verbatim.
    if (character === "`") {
      const ticks = /^`+/.exec(rest)![0];
      const close = rest.indexOf(ticks, ticks.length);
      const end = close < 0 ? ticks.length : close + ticks.length;
      out += rest.slice(0, end);
      index += end;
      continue;
    }
    if (character === "\\") {
      const next = text[index + 1];
      if (next === "[" || next === "(") {
        const close = findClose(text, next === "[" ? "\\]" : "\\)", index + 2);
        if (close >= 0) {
          out += add({ tex: text.slice(index + 2, close).trim(), display: next === "[" });
          index = close + 2;
          continue;
        }
        if (next === "[" && options.streaming) {
          out += add({ tex: text.slice(index + 2).trim(), display: true, pending: true });
          break;
        }
      }
      const environment = BEGIN.exec(rest);
      if (environment) {
        const end = `\\end{${environment[1]}}`;
        const close = text.indexOf(end, index);
        if (close >= 0) {
          out += add({ tex: text.slice(index, close + end.length).trim(), display: true });
          index = close + end.length;
          continue;
        }
        if (options.streaming) {
          out += add({ tex: rest.trim(), display: true, pending: true });
          break;
        }
      }
      // Any other escape (\$, \_, \\…) stays as written.
      out += text.slice(index, index + 2);
      index += 2;
      continue;
    }
    if (character === "$") {
      if (text[index + 1] === "$") {
        const close = findClose(text, "$$", index + 2);
        if (close >= 0 && text.slice(index + 2, close).trim()) {
          out += add({ tex: text.slice(index + 2, close).trim(), display: true });
          index = close + 2;
          continue;
        }
        if (close < 0 && options.streaming) {
          out += add({ tex: text.slice(index + 2).trim(), display: true, pending: true });
          break;
        }
        out += "$$";
        index += 2;
        continue;
      }
      // Inline $…$, as Pandoc reads it: no space inside the dollars and no
      // digit right after the closing one, so "$5 and $10" stays money.
      if (!isSpace(text[index + 1])) {
        let close = findClose(text, "$", index + 1, true);
        while (close >= 0 && (isSpace(text[close - 1]) || /\d/.test(text[close + 1] || "") || text[close + 1] === "$"))
          close = text[close + 1] === "$" ? -1 : findClose(text, "$", close + 1, true);
        if (close > index + 1) {
          out += add({ tex: text.slice(index + 1, close), display: false });
          index = close + 1;
          continue;
        }
      }
    }
    out += character;
    index++;
  }
  return { text: out, segments };
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Rendered formulas, kept while an answer streams and re-renders. */
const rendered = new Map<string, string>();

export function renderTex(tex: string, display: boolean) {
  if (!katex) return null;
  const key = `${display ? "D" : "I"}${tex}`;
  const hit = rendered.get(key);
  if (hit !== undefined) return hit;
  let html: string;
  try {
    html = katex.renderToString(tex, {
      displayMode: display,
      throwOnError: true,
      strict: "ignore",
      trust: false,
      output: "htmlAndMathml",
      maxSize: 40,
      maxExpand: 500,
    });
  } catch (error) {
    // Unreadable LaTeX shows as its source, with the reason on hover.
    const reason = error instanceof Error ? error.message.replace(/^KaTeX parse error: /, "") : "";
    html = `<code class="gx-math-error" title="${escapeHtml(reason)}">${escapeHtml(display ? tex : `$${tex}$`)}</code>`;
  }
  if (rendered.size > 800) rendered.delete(rendered.keys().next().value!);
  rendered.set(key, html);
  return html;
}

const COPY_ICON =
  '<svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="7" width="9.5" height="9.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';

/** HTML for one formula; display formulas get a frame that scrolls and copies. */
function renderSegment(segment: MathSegment) {
  if (segment.pending)
    return `<span class="gx-math-block is-pending" aria-busy="true"><code>${escapeHtml(segment.tex)}</code></span>`;
  const html = renderTex(segment.tex, segment.display);
  // Until KaTeX has loaded, the formula shows as its source.
  if (html === null) {
    const kind = segment.display ? "gx-math-block" : "gx-math-inline";
    return `<span class="${kind} is-loading" data-math-loading data-tex="${escapeHtml(segment.tex)}"><code>${escapeHtml(segment.tex)}</code></span>`;
  }
  if (!segment.display) return `<span class="gx-math-inline" data-tex="${escapeHtml(segment.tex)}">${html}</span>`;
  return `<span class="gx-math-block" data-tex="${escapeHtml(segment.tex)}"><span class="gx-math-scroll" tabindex="0" role="group" aria-label="Formula">${html}</span><button type="button" class="gx-math-copy" aria-label="Copy LaTeX" title="Copy LaTeX">${COPY_ICON}</button></span>`;
}

/** Puts the formulas back into the HTML Markdown produced. */
export function restoreMath(html: string, segments: MathSegment[]) {
  if (!segments.length) return html;
  return html
    .replace(/<p>\s*GXMATH(\d+)Z\s*<\/p>/g, (match, index: string) => {
      const segment = segments[Number(index)];
      return segment?.display ? renderSegment(segment) : match;
    })
    .replace(TOKEN, (match, index: string) => {
      const segment = segments[Number(index)];
      return segment ? renderSegment(segment) : match;
    });
}

/** Renders formulas that were shown as source while KaTeX loaded. */
export function upgradeMath(root: Element, sanitize: (html: string) => string) {
  root.querySelectorAll("[data-math-loading]").forEach((node) => {
    const segment = { tex: node.getAttribute("data-tex") || "", display: node.classList.contains("gx-math-block") };
    const html = renderSegment(segment);
    if (!html.includes("data-math-loading")) node.outerHTML = sanitize(html);
  });
}
