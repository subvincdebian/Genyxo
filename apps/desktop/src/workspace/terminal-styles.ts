const setAttribute = Element.prototype.setAttribute;

HTMLSpanElement.prototype.setAttribute = function (name, value) {
  if (name === "style") this.style.cssText = value;
  else setAttribute.call(this, name, value);
};

export function applyInjectedStyles(host: HTMLElement): () => void {
  const sheets = new Map<HTMLStyleElement, CSSStyleSheet>();
  const adopt = (element: HTMLStyleElement) => {
    let sheet = sheets.get(element);
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheets.set(element, sheet);
      document.adoptedStyleSheets.push(sheet);
    }
    sheet.replaceSync(element.textContent ?? "");
  };
  const apply = (node: Node) => {
    if (node instanceof HTMLStyleElement) adopt(node);
    else if (node instanceof HTMLElement)
      for (const element of node.querySelectorAll("style")) adopt(element);
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.target instanceof HTMLStyleElement) adopt(record.target);
      for (const node of record.addedNodes) apply(node);
    }
  });
  observer.observe(host, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    const owned = new Set(sheets.values());
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (sheet) => !owned.has(sheet),
    );
  };
}
