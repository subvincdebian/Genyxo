import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { loadMath, mathEngine, watchMath } from "./math-engine";
import { usePreferences } from "./preferences-context";
import { CopyButton } from "./ui";

function useFormula(tex: string, display: boolean, live: boolean) {
  const host = useRef<HTMLSpanElement>(null);
  const engine = useSyncExternalStore(watchMath, mathEngine);
  useEffect(() => void loadMath(), []);
  useLayoutEffect(() => {
    const node = host.current;
    if (!node || !engine) return;
    try {
      if (engine === "failed") throw new Error("math is unavailable");
      const draft = document.createElement("span");
      engine.draw(tex, draft, display);
      node.replaceChildren(...draft.childNodes);
      node.dataset.state = "ready";
    } catch {
      if (live) {
        node.dataset.state ??= "pending";
        return;
      }
      node.textContent = tex;
      node.dataset.state = "source";
    }
  }, [display, engine, live, tex]);
  return host;
}

export function InlineFormula({ tex }: { tex: string }) {
  const { t } = usePreferences();
  const host = useFormula(tex, false, false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1_600);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => {
    if (getSelection()?.isCollapsed === false) return;
    void navigator.clipboard.writeText(tex).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  return (
    <span
      role="button"
      tabIndex={0}
      className="gx-math"
      aria-label={`${t("Copy LaTeX", "Скопировать LaTeX")}: ${tex}`}
      data-tip={
        copied
          ? t("Copied", "Скопировано")
          : t("Copy LaTeX", "Скопировать LaTeX")
      }
      onClick={copy}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        copy();
      }}
    >
      <span ref={host} />
    </span>
  );
}

export function Formula({
  tex,
  live = false,
}: {
  tex: string;
  live?: boolean;
}) {
  const { t } = usePreferences();
  const host = useFormula(tex, true, live);
  return (
    <span className="gx-formula" aria-busy={live || undefined}>
      <span className="gx-formula-scroll" tabIndex={0}>
        <span ref={host} />
      </span>
      {!live && (
        <CopyButton
          value={() => tex}
          label={t("Copy LaTeX", "Скопировать LaTeX")}
        />
      )}
    </span>
  );
}
