export type CanvasDocument = Readonly<{ content: string; language: string; title?: string }>;

const LIVE = new Set(["html", "svg", "jsx", "tsx", "react"]);
const FENCE = /```([\w#+.-]*)([^\n]*)\n([\s\S]*?)```/g;
const ENOUGH_LINES = 12;

export const openCanvas = (detail: CanvasDocument) => document.dispatchEvent(new CustomEvent("genyxo:canvas-open", { detail }));

export function canvasDocument(answer: string): (CanvasDocument & { named: boolean; lines: number }) | null {
  const blocks = [...answer.matchAll(FENCE)].flatMap(([, tag, info, body]) => {
    const language = tag.toLowerCase();
    const content = body.replace(/\n$/, "");
    const lines = content.split("\n").length;
    return LIVE.has(language) && lines >= ENOUGH_LINES ? [{ language, content, lines, named: /(?:file(?:name)?|title)=/.test(info) }] : [];
  });
  return blocks.sort((left, right) => right.content.length - left.content.length)[0] ?? null;
}
