import { openLink } from "./links";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITheme } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useExplain } from "./use-code-explain";
import { codeApi, type CodeProject } from "./code-api";
import { onOpenedProject, openedProject, setOpenedProject } from "./code-project";
import { usePreferences } from "./preferences-context";
import { sides } from "./side-instance";
import { signal } from "./signals";
import { isMac } from "./platform";
import { belongsToApp, takeChunk } from "./terminal-input";
import { applyInjectedStyles } from "./terminal-styles";
import { Button, Icon, Problem, useFeedback } from "./ui";

const acknowledgeEvery = 64 * 1024;
const running = new Map<string, string>();

export async function terminalBusy(tab: string): Promise<boolean> {
  const id = running.get(tab);
  return id ? codeApi.terminalBusy(id).catch(() => false) : false;
}

function themeNow(): ITheme {
  const style = getComputedStyle(document.documentElement);
  const color = (name: string) => style.getPropertyValue(name).trim();
  return {
    background: color("--bg"),
    foreground: color("--ink"),
    cursor: color("--ink"),
    cursorAccent: color("--bg"),
    selectionBackground: color("--line-strong"),
    scrollbarSliderBackground: color("--line-strong"),
    overviewRulerBorder: color("--bg"),
    red: "#e0706a",
    green: "#5fb98a",
    yellow: "#d6a552",
    blue: "#6c9fe8",
    magenta: "#b494e6",
    cyan: "#59b8b8",
  };
}

function Screen({
  tab,
  project,
  shown,
  onEnd,
}: {
  tab: string;
  project: string;
  shown: boolean;
  onEnd: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal>(null);
  const { t } = usePreferences();
  const explain = useExplain();
  const [failure, setFailure] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef({ t, onEnd });
  useEffect(() => {
    latest.current = { t, onEnd };
  });

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let live = true;
    let id: string | null = null;
    let typed = "";
    let sending = false;
    let unread = 0;
    let resizing: ReturnType<typeof setTimeout> | undefined;
    const style = getComputedStyle(document.documentElement);
    const term = new Terminal({
      cursorBlink: true,
      fontFamily: style.getPropertyValue("--mono"),
      fontSize: 13,
      lineHeight: 1.2,
      minimumContrastRatio: 4.5,
      scrollback: 5_000,
      theme: themeNow(),
      windowsPty: { backend: "conpty" },
      linkHandler: {
        activate: (_event, url) => openLink(url),
      },
    });
    const fit = new FitAddon();
    const release = applyInjectedStyles(element);
    term.loadAddon(fit);
    term.open(element);
    terminal.current = term;

    async function send() {
      if (sending || !id) return;
      sending = true;
      while (typed && id) {
        const [part, rest] = takeChunk(typed);
        typed = rest;
        await codeApi.terminalWrite(id, part).catch(() => {});
      }
      sending = false;
    }
    term.onData((data) => {
      typed += data;
      void send();
    });
    term.onResize(({ cols, rows }) => {
      clearTimeout(resizing);
      resizing = setTimeout(() => {
        if (id) void codeApi.terminalResize(id, cols, rows).catch(() => {});
      }, 60);
    });
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown") return true;
      if (isMac) return !belongsToApp(event);
      if (event.ctrlKey && !event.altKey && event.code === "KeyC") {
        if (!term.hasSelection()) return true;
        event.preventDefault();
        void navigator.clipboard.writeText(term.getSelection()).catch(() => {});
        term.clearSelection();
        return false;
      }
      if (event.ctrlKey && !event.altKey && event.code === "KeyV") return false;
      return !belongsToApp(event);
    });

    const measure = () => {
      if (element.offsetParent && element.clientWidth > 40) fit.fit();
    };
    const observer = new ResizeObserver(() => requestAnimationFrame(measure));
    observer.observe(element);
    const paint = () => {
      term.options.theme = themeNow();
    };
    const themes = new MutationObserver(paint);
    themes.observe(document.documentElement, {
      attributeFilter: ["data-theme"],
    });
    const scheme = matchMedia("(prefers-color-scheme: light)");
    scheme.addEventListener("change", paint);

    const ended = (code: number) => {
      id = null;
      running.delete(tab);
      if (!live) return;
      if (code === 0) return latest.current.onEnd();
      term.options.disableStdin = true;
      term.options.cursorBlink = false;
      term.write(
        `\r\n${latest.current.t(
          `The process ended with code ${code}.`,
          `Процесс завершён с кодом ${code}.`,
        )}\r\n`,
      );
    };
    measure();
    codeApi
      .terminalOpen(
        {
          project,
          columns: term.cols,
          rows: term.rows,
          russian: document.documentElement.lang === "ru",
        },
        (message) => {
          if (typeof message === "number") return ended(message);
          if (!live) return;
          term.write(message, () => {
            unread += message.byteLength;
            if (unread < acknowledgeEvery || !id) return;
            void codeApi.terminalAck(id, unread).catch(() => {});
            unread = 0;
          });
        },
      )
      .then(
        (next) => {
          if (!live) return void codeApi.terminalClose(next).catch(() => {});
          id = next;
          running.set(tab, next);
          void codeApi.terminalResize(next, term.cols, term.rows).catch(() => {});
          void send();
        },
        (error: unknown) => live && setFailure(error),
      );

    return () => {
      live = false;
      running.delete(tab);
      if (id) void codeApi.terminalClose(id).catch(() => {});
      clearTimeout(resizing);
      observer.disconnect();
      themes.disconnect();
      scheme.removeEventListener("change", paint);
      terminal.current = null;
      term.dispose();
      release();
    };
  }, [attempt, project, tab]);

  useEffect(() => {
    if (shown) terminal.current?.focus();
  }, [shown]);

  return (
    <>
      {failure !== null && (
        <Problem
          className="gx-block-text"
          text={explain(failure)}
          onRetry={() => {
            setFailure(null);
            setAttempt((value) => value + 1);
          }}
        />
      )}
      <div ref={host} className="gx-terminal" hidden={failure !== null} />
    </>
  );
}

export function TerminalTab({
  tab,
  folder,
  shown,
  onFolder,
  onEnd,
}: {
  tab: string;
  folder?: string;
  shown: boolean;
  onFolder: () => void;
  onEnd: () => void;
}) {
  const { t } = usePreferences();
  const explain = useExplain();
  const { notify } = useFeedback();
  const current = useSyncExternalStore(onOpenedProject, openedProject);
  const [started, setStarted] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = folder ?? (current?.trusted ? current.id : null);
  if (started === null && ready !== null && shown) setStarted(ready);
  useEffect(() => {
    if (started !== null) sides.patch(tab, { folder: started });
  }, [started, tab]);

  const trust = useCallback(
    async (project: CodeProject) => {
      setBusy(true);
      try {
        const accepted = await codeApi.trust(
          project.id,
          document.documentElement.lang === "ru",
        );
        if (!accepted) return;
        signal("trusted", project.id);
        setOpenedProject({ ...project, trusted: true });
      } catch (error) {
        notify(explain(error), { tone: "error" });
      } finally {
        setBusy(false);
      }
    },
    [explain, notify],
  );

  if (started !== null)
    return <Screen tab={tab} project={started} shown={shown} onEnd={onEnd} />;
  return (
    <div className="gx-side-empty">
      <Icon name="terminal" />
      <p>
        {current
          ? t(
              "The terminal opens only in folders you trust.",
              "Терминал открывается только в папке, которой вы доверяете.",
            )
          : t(
              "The terminal opens in your project folder.",
              "Терминал откроется в папке проекта.",
            )}
      </p>
      {current ? (
        <Button busy={busy} onClick={() => void trust(current)}>
          {t(`Trust ${current.name}`, `Доверять папке ${current.name}`)}
        </Button>
      ) : (
        <Button icon="folder" onClick={onFolder}>
          {t("Open folder", "Открыть папку")}
        </Button>
      )}
    </div>
  );
}
