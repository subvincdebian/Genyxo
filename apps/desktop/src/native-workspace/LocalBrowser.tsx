import { Fragment, createElement, useMemo, type ReactNode } from "react";
import type { Text } from "../p02/preferences";
import type { LocalFile } from "./menu-local";

const allowed = new Set([
  "p",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "code",
  "strong",
  "em",
  "b",
  "i",
  "s",
  "u",
  "br",
  "hr",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "caption",
  "dl",
  "dt",
  "dd",
  "details",
  "summary",
]);
const ignored = new Set([
  "head",
  "script",
  "style",
  "template",
  "noscript",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "audio",
  "video",
  "picture",
  "input",
  "select",
  "textarea",
  "button",
  "option",
]);
const html = "http://www.w3.org/1999/xhtml";

// A template's contents belong to an inert document: even raw markup never
// enters the live DOM. Project only HTML text and known tags to React; original
// attributes, styles, custom elements, URLs and resources are never copied.
export function projectLocalHtml(source: string): {
  nodes: ReactNode[];
  limited: boolean;
} {
  const template = document.createElement("template");
  template.innerHTML = source;
  let remaining = 3000;
  let limited = false;
  function children(parent: ParentNode, depth: number): ReactNode[] {
    const result: ReactNode[] = [];
    if (depth > 35) {
      limited = true;
      return result;
    }
    for (let i = 0; i < parent.childNodes.length; i++) {
      if (remaining-- <= 0) {
        limited = true;
        break;
      }
      const node = parent.childNodes[i];
      if (node.nodeType === Node.TEXT_NODE) {
        result.push(node.textContent ?? "");
      } else if (node instanceof Element && node.namespaceURI === html) {
        const name = node.localName;
        if (ignored.has(name)) continue;
        const tag = name === "h1" || name === "title" ? "h2" : name;
        if (tag === "br" || tag === "hr")
          result.push(createElement(tag, { key: i }));
        else if (allowed.has(tag))
          result.push(
            createElement(tag, { key: i }, ...children(node, depth + 1)),
          );
        else
          result.push(
            createElement(Fragment, { key: i }, ...children(node, depth + 1)),
          );
      }
    }
    return result;
  }
  const nodes = children(template.content, 0);
  return { nodes, limited };
}

export function LocalBrowser({
  t,
  file,
  pick,
}: {
  t: Text;
  file: LocalFile | null;
  pick: () => void;
}) {
  const projected = useMemo(
    () => (file ? projectLocalHtml(file.text) : null),
    [file],
  );
  return (
    <section className="native-static-browser">
      <div className="native-static-browser-tools">
        <button type="button" className="native-secondary" onClick={pick}>
          {t("Open HTML file…", "Открыть HTML-файл…")}
        </button>
        <p className="muted">
          {t(
            "Offline HTML preview. Links, scripts, forms and external resources are not loaded.",
            "Локальный просмотр HTML без ссылок, скриптов, форм и внешних ресурсов.",
          )}
        </p>
      </div>
      {file && projected && (
        <>
          <h3>{file.name}</h3>
          <article
            className="native-static-document"
            aria-label={t("HTML document", "HTML-документ")}
            tabIndex={0}
          >
            {projected.nodes.length
              ? projected.nodes
              : t(
                  "No readable HTML content.",
                  "Нет доступного содержимого HTML.",
                )}
          </article>
          {(file.shortened || projected.limited) && (
            <p role="status">
              {t(
                "Only part of this document is shown.",
                "Показана только часть документа.",
              )}
            </p>
          )}
        </>
      )}
    </section>
  );
}
