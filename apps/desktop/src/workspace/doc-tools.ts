import { closestIn, insertBlock } from "./doc-commands";
import { documentMarkdown, documentNodes, type DocTools } from "./doc-dom";
import { loadImage } from "./Markdown";
import { mathEngine } from "./math-engine";

export function drawMath(tex: string, node: HTMLElement, display: boolean) {
  const engine = mathEngine();
  if (!engine || engine === "failed" || !tex.trim()) {
    node.textContent = tex || "ƒ";
    node.dataset.state = tex.trim() ? "source" : "empty";
    return;
  }
  try {
    const draft = document.createElement("span");
    engine.draw(tex, draft, display);
    node.replaceChildren(...draft.childNodes);
    delete node.dataset.state;
  } catch {
    node.textContent = tex;
    node.dataset.state = "source";
  }
}
export const tools: DocTools = { image: loadImage, math: drawMath };

export function pasteContent(
  root: HTMLElement,
  range: Range,
  data: DataTransfer,
): boolean {
  const plain = data.getData("text/plain").replace(/\r\n?/g, "\n");
  const html = data.getData("text/html");
  if (
    closestIn(root, range.startContainer, "pre,td,th") ||
    (!html && !plain.includes("\n"))
  ) {
    document.execCommand(
      "insertText",
      false,
      closestIn(root, range.startContainer, "td,th")
        ? plain.replace(/\s*\n\s*/g, " ")
        : plain,
    );
    return false;
  }
  const source = html
    ? documentMarkdown(new DOMParser().parseFromString(html, "text/html").body)
    : plain;
  const nodes = documentNodes(source || plain, tools);
  if (nodes.length === 1 && nodes[0] instanceof HTMLParagraphElement) {
    const holder = document.createDocumentFragment();
    const last = nodes[0].lastChild;
    holder.append(...nodes[0].childNodes);
    range.deleteContents();
    range.insertNode(holder);
    range.collapse(false);
    if (last) range.setStartAfter(last);
  } else {
    range.deleteContents();
    for (const node of nodes)
      if (node instanceof HTMLElement) {
        insertBlock(root, node);
        const selection = getSelection();
        const next = document.createRange();
        next.selectNodeContents(node);
        next.collapse(false);
        selection?.removeAllRanges();
        selection?.addRange(next);
      }
  }
  return true;
}
