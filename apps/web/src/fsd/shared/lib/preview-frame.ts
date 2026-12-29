export const PREVIEW_FRAME = "/preview-frame";

export const fillPreview = (frame: HTMLIFrameElement, html: string) =>
  frame.contentWindow?.postMessage({ genyxoPreview: html }, "*");
