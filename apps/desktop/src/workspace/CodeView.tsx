import {
  Fragment,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  colorLines,
  grammarOf,
  hasGrammar,
  loadGrammar,
  watchGrammars,
  type Line,
} from "./code-colors";
import {
  copyable,
  diffKind,
  fileName,
  isPlain,
  isTerminal,
  languageId,
  languageName,
  tidyJson,
} from "./code-info";
import { usePreferences } from "./preferences-context";
import { saveFile } from "./save-file";
import { CopyButton, Icon, IconButton } from "./ui";

const LONG = 32;

export function useLines(source: string, language: string) {
  const grammar = grammarOf(language);
  const painted = useSyncExternalStore(watchGrammars, () =>
    hasGrammar(grammar),
  );
  useEffect(() => {
    if (grammar) void loadGrammar(grammar);
  }, [grammar]);
  return useMemo(
    () => colorLines(source, language, painted),
    [language, painted, source],
  );
}

const pieces = (line: Line) =>
  line.map((piece, index) =>
    piece.kind === "plain" ? (
      piece.text
    ) : (
      <span key={index} className={`gx-${piece.kind}`}>
        {piece.text}
      </span>
    ),
  );

const CodeLine = memo(function CodeLine({
  line,
  kind,
}: {
  line: Line;
  kind?: string;
}) {
  return (
    <span className="gx-line-row" data-kind={kind}>
      {pieces(line)}
      {"\n"}
    </span>
  );
});

export const CodeText = memo(function CodeText({
  source,
  language,
}: {
  source: string;
  language: string;
}) {
  const lines = useLines(source, language);
  return lines.map((line, index) => (
    <Fragment key={index}>
      {index > 0 && "\n"}
      {pieces(line)}
    </Fragment>
  ));
});

export function CodeBlock({
  source: raw,
  language,
  name = "",
  live = false,
  title,
  tools,
}: {
  source: string;
  language: string;
  name?: string;
  live?: boolean;
  title?: string;
  tools?: ReactNode;
}) {
  const { t } = usePreferences();
  const source = useMemo(
    () => (live ? raw : tidyJson(raw, language)).replace(/\n+$/, ""),
    [language, live, raw],
  );
  const plain = isPlain(language);
  const diff = languageId(language) === "diff";
  const lines = useLines(source, language);
  const long = lines.length > LONG;
  const [open, setOpen] = useState(false);
  const [wrap, setWrap] = useState(plain);
  const figure = useRef<HTMLElement>(null);
  const body = useRef<HTMLPreElement>(null);
  const folded = long && !open;
  useLayoutEffect(() => {
    const element = body.current;
    if (element && live && folded) element.scrollTop = element.scrollHeight;
  }, [folded, live, source]);
  useLayoutEffect(() => {
    if (!live && body.current) body.current.scrollTop = 0;
  }, [live]);
  const label =
    name || title || (plain ? t("Text", "Текст") : languageName(language));
  return (
    <figure
      ref={figure}
      className="gx-code"
      data-folded={folded || undefined}
      data-live={live || undefined}
    >
      <figcaption>
        <Icon
          name={
            name || plain ? "file" : isTerminal(language) ? "terminal" : "code"
          }
        />
        <span title={name || undefined}>{label}</span>
        {tools}
        <IconButton
          icon="wrap"
          label={t("Wrap lines", "Перенос строк")}
          aria-pressed={wrap}
          onClick={() => setWrap(!wrap)}
        />
        <IconButton
          icon="download"
          label={t("Save as a file", "Сохранить файлом")}
          onClick={() => saveFile(source, fileName(language, name))}
        />
        <CopyButton value={() => copyable(source, language)} />
      </figcaption>
      <pre
        ref={body}
        tabIndex={0}
        data-wrap={wrap || undefined}
        data-numbers={
          (!plain && !diff && !isTerminal(language) && lines.length > 2) ||
          undefined
        }
        data-wide={lines.length > 99 || undefined}
      >
        <code>
          {lines.map((line, index) => (
            <CodeLine
              key={index}
              line={line}
              kind={
                diff
                  ? diffKind(line.map((piece) => piece.text).join(""))
                  : undefined
              }
            />
          ))}
        </code>
      </pre>
      {long && !live && (
        <button
          type="button"
          className="gx-code-more"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            if (open)
              requestAnimationFrame(() =>
                figure.current?.scrollIntoView({ block: "nearest" }),
              );
          }}
        >
          {open
            ? t("Show less", "Свернуть")
            : t(
                `Show all ${lines.length} lines`,
                `Показать все строки: ${lines.length}`,
              )}
          <Icon name="down" />
        </button>
      )}
    </figure>
  );
}
