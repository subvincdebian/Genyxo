type Engine = Readonly<{
  draw: (tex: string, node: HTMLElement, display: boolean) => void;
}>;

let engine: Engine | null = null;
let failed = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

export const watchMath = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const mathEngine = (): Engine | "failed" | null =>
  engine ?? (failed ? "failed" : null);

export function loadMath() {
  loading ??= Promise.all([import("katex"), import("katex/dist/katex.min.css")])
    .then(async ([{ default: katex }]) => {
      await import("katex/contrib/mhchem");
      await import("katex/contrib/copy-tex");
      engine = {
        draw: (tex, node, displayMode) =>
          katex.render(tex, node, {
            displayMode,
            throwOnError: true,
            strict: "ignore",
            trust: false,
            maxSize: 40,
            maxExpand: 500,
          }),
      };
    })
    .catch(() => {
      failed = true;
    })
    .then(() => {
      for (const listener of listeners) listener();
    });
  return loading;
}
