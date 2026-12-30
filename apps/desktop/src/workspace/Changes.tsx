import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { textFile } from "./attachments";
import type { Line } from "./code-colors";
import {
  codeApi,
  type CodeProject,
  type CodeReview,
  type ReviewFile,
} from "./code-api";
import { useLines } from "./CodeView";
import {
  gapAfter,
  gapBefore,
  gapRows,
  linesOf,
  newFile,
  readDiff,
  type DiffRow,
  type FileDiff,
  type Gap,
  type Span,
} from "./diff-rows";
import { useFinishedSteps } from "./Files";
import { languageOf } from "./highlight";
import { usePreferences } from "./preferences-context";
import { signal } from "./signals";
import {
  Button,
  Icon,
  IconButton,
  Loading,
  Menu,
  Problem,
  SearchField,
  useFeedback,
} from "./ui";
import { useExplain } from "./use-code-explain";
import { useRemote } from "./use-remote";

const FEW = 3;
const PAGE = 600;
const QUOTE = 6_000;
const wrapKey = "genyxo.desktop.changes-wrap.v1";

type FileState = "new" | "deleted" | "renamed" | "changed";
const stateOf = ({ status }: ReviewFile): FileState => {
  if (status === "??" || status.startsWith("A")) return "new";
  if (status.includes("D")) return "deleted";
  return status.startsWith("R") ? "renamed" : "changed";
};
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

const loadDiff = async (project: string, file: ReviewFile) => {
  const source = await codeApi.diff(project, file.path);
  if (source.trim() || file.status !== "??")
    return { source, diff: readDiff(source) };
  const { content } = await codeApi.read(project, file.path);
  return { source: content, diff: newFile(content) };
};

function Counts({
  added,
  removed,
}: {
  added: number | null;
  removed: number | null;
}) {
  if (!added && !removed) return null;
  return (
    <span className="gx-diff-counts">
      {Boolean(added) && <ins>+{added}</ins>}
      {Boolean(removed) && <del>−{removed}</del>}
    </span>
  );
}

function marked(line: Line, [start, end]: Span) {
  let at = 0;
  return line.flatMap((piece, index) => {
    const from = at;
    at += piece.text.length;
    const left = Math.max(0, Math.min(piece.text.length, start - from));
    const right = Math.max(left, Math.min(piece.text.length, end - from));
    const slices = [
      [piece.text.slice(0, left), false],
      [piece.text.slice(left, right), true],
      [piece.text.slice(right), false],
    ] as const;
    return slices.map(([text, changed], slot) => {
      if (!text) return null;
      const key = `${index}:${slot}`;
      const kind = piece.kind === "plain" ? undefined : `gx-${piece.kind}`;
      return changed ? (
        <mark key={key} className={kind}>
          {text}
        </mark>
      ) : (
        <span key={key} className={kind}>
          {text}
        </span>
      );
    });
  });
}

const whole: Span = [0, 0];
const Row = memo(function Row({ row, line }: { row: DiffRow; line: Line }) {
  return (
    <div className="gx-diff-row" data-kind={row.kind}>
      <i data-line={row.before ?? undefined} />
      <i data-line={row.after ?? undefined} />
      <code>{row.text ? marked(line, row.mark ?? whole) : "\n"}</code>
    </div>
  );
});

const Rows = memo(function Rows({
  rows,
  language,
}: {
  rows: readonly DiffRow[];
  language: string;
}) {
  const side = (skip: DiffRow["kind"]) =>
    rows
      .filter((row) => row.kind !== skip)
      .map((row) => row.text)
      .join("\n");
  const before = useLines(side("add"), language);
  const after = useLines(side("remove"), language);
  const places = useMemo(() => {
    let old = -1;
    let now = -1;
    return rows.map((row) => {
      if (row.kind !== "add") old += 1;
      if (row.kind !== "remove") now += 1;
      return row.kind === "remove" ? old : now;
    });
  }, [rows]);
  return rows.map((row, index) => (
    <Row
      key={`${row.before}:${row.after}`}
      row={row}
      line={
        (row.kind === "remove" ? before : after)[places[index]] ?? [
          { kind: "plain", text: row.text },
        ]
      }
    />
  ));
});

function Expander({
  gap,
  content,
  language,
  onLoad,
}: {
  gap: Gap;
  content: readonly string[] | null;
  language: string;
  onLoad: () => Promise<boolean>;
}) {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);
  if (open && content)
    return <Rows rows={gapRows(gap, content)} language={language} />;
  return (
    <button
      type="button"
      className="gx-diff-more"
      onClick={() => void onLoad().then((loaded) => loaded && setOpen(true))}
    >
      <Icon name="down" />
      {t(
        `Show unchanged lines: ${gap.count}`,
        `Показать строки без изменений: ${gap.count}`,
      )}
    </button>
  );
}

function DiffBody({
  diff,
  path,
  full,
  rest,
  content,
  onLoad,
}: {
  diff: FileDiff;
  path: string;
  full: boolean;
  rest: boolean;
  content: readonly string[] | null;
  onLoad: () => Promise<boolean>;
}) {
  const { t } = usePreferences();
  const [limit, setLimit] = useState(PAGE);
  const [below, setBelow] = useState(false);
  const language = languageOf(path);
  const parts = useMemo(() => {
    let left = limit;
    return diff.parts.flatMap((part, index) => {
      if (left <= 0) return [];
      const rows = part.rows.slice(0, left);
      left -= rows.length;
      return [{ rows, index }];
    });
  }, [diff, limit]);
  const total = diff.parts.reduce((sum, part) => sum + part.rows.length, 0);
  if (!total)
    return (
      <p className="gx-diff-note">
        {diff.binary
          ? t(
              "This is not a text file, so there is nothing to compare.",
              "Это не текстовый файл, сравнить строки нельзя.",
            )
          : t("No text changes.", "Текстовых изменений нет.")}
      </p>
    );
  const between = (gap: Gap | null, shown = full) => {
    if (!gap) return null;
    if (shown && content)
      return <Rows rows={gapRows(gap, content)} language={language} />;
    return (
      <Expander
        gap={gap}
        content={content}
        language={language}
        onLoad={onLoad}
      />
    );
  };
  return (
    <>
      {parts.map(({ rows, index }) => (
        <div key={index} className="gx-diff-part">
          {between(gapBefore(diff, index))}
          <Rows rows={rows} language={language} />
        </div>
      ))}
      {total > limit ? (
        <button
          type="button"
          className="gx-diff-more"
          onClick={() => setLimit(limit + PAGE)}
        >
          <Icon name="down" />
          {t(
            `Show more changes: ${total - limit}`,
            `Показать ещё изменения: ${total - limit}`,
          )}
        </button>
      ) : (
        rest &&
        (content ? (
          between(gapAfter(diff, content.length), full || below)
        ) : (
          <button
            type="button"
            className="gx-diff-more"
            onClick={() => {
              setBelow(true);
              void onLoad();
            }}
          >
            <Icon name="down" />
            {t("Show the lines below", "Показать строки ниже")}
          </button>
        ))
      )}
    </>
  );
}

function ChangedFile({
  project,
  file,
  open,
  version,
  onToggle,
  onOpenFile,
}: {
  project: CodeProject;
  file: ReviewFile;
  open: boolean;
  version: string;
  onToggle: () => void;
  onOpenFile: (path: string) => void;
}) {
  const { t } = usePreferences();
  const explain = useExplain();
  const { notify } = useFeedback();
  const state = stateOf(file);
  const [loaded, setLoaded] = useState<Awaited<
    ReturnType<typeof loadDiff>
  > | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [content, setContent] = useState<readonly string[] | null>(null);
  const [full, setFull] = useState(false);
  const { path, status } = file;
  useEffect(() => {
    if (!open) return;
    let current = true;
    loadDiff(project.id, { path, status, added: null, removed: null }).then(
      (next) => {
        if (!current) return;
        setLoaded((now) => (now?.source === next.source ? now : next));
        setError(null);
        setContent(null);
        setFull(false);
      },
      (failure: unknown) => current && setError(failure),
    );
    return () => {
      current = false;
    };
  }, [attempt, open, path, project.id, status, version]);
  const failed = (failure: unknown) =>
    notify(explain(failure), { tone: "error" });
  const loadContent = async () => {
    if (content) return true;
    try {
      const next = await codeApi.read(project.id, path);
      setContent(linesOf(next.content));
      return true;
    } catch (failure) {
      failed(failure);
      return false;
    }
  };
  const withDiff = (use: (source: string) => void) =>
    void loadDiff(project.id, file).then(({ source }) => use(source), failed);
  const copy = (text: string) =>
    void navigator.clipboard
      .writeText(text)
      .then(() => notify(t("Copied", "Скопировано")), failed);
  const gone = state === "deleted";
  const badges: Readonly<Record<FileState, string>> = {
    new: t("New", "Новый"),
    deleted: t("Deleted", "Удалён"),
    renamed: t("Renamed", "Переименован"),
    changed: "",
  };
  return (
    <section
      className="gx-diff-file"
      data-open={open || undefined}
      aria-label={path}
    >
      <header>
        <button
          type="button"
          className="gx-diff-name"
          aria-expanded={open}
          title={path}
          onClick={onToggle}
        >
          <Icon name="right" />
          <strong>{nameOf(path)}</strong>
          <small>{folderOf(path)}</small>
        </button>
        {badges[state] && (
          <span className="gx-diff-badge" data-state={state}>
            {badges[state]}
          </span>
        )}
        <Counts added={file.added} removed={file.removed} />
        <IconButton
          icon="external"
          label={t("Open file", "Открыть файл")}
          disabled={gone}
          onClick={() => onOpenFile(path)}
        />
        <Menu
          trigger={<Icon name="more" />}
          className="gx-icon-button"
          label={t(`Actions: ${nameOf(path)}`, `Действия: ${nameOf(path)}`)}
          items={[
            {
              label: t("Attach to the message", "Прикрепить к сообщению"),
              icon: "attach",
              onSelect: () =>
                withDiff((source) =>
                  signal(
                    "files",
                    JSON.stringify([
                      textFile(`${nameOf(path)}.diff.txt`, source),
                    ]),
                  ),
                ),
            },
            {
              label: t("Ask in a side chat", "Спросить в боковом чате"),
              icon: "chat",
              onSelect: () =>
                withDiff((source) =>
                  signal("ask", `${path}\n\n${source.slice(0, QUOTE)}`),
                ),
            },
            "-",
            {
              label: t("Copy path", "Копировать путь"),
              icon: "copy",
              onSelect: () => copy(path),
            },
            {
              label: t("Copy changes", "Копировать изменения"),
              icon: "copy",
              onSelect: () => withDiff(copy),
            },
            ...(gone
              ? []
              : ([
                  "-",
                  {
                    label: full
                      ? t("Show only changes", "Показать только изменения")
                      : t("Show whole file", "Показать файл целиком"),
                    icon: "file",
                    disabled: state === "new",
                    onSelect: () => {
                      if (full) return setFull(false);
                      if (!open) onToggle();
                      void loadContent().then((done) => done && setFull(true));
                    },
                  },
                  {
                    label: t("Open file", "Открыть файл"),
                    icon: "external",
                    onSelect: () => onOpenFile(path),
                  },
                  ...(project.host
                    ? []
                    : [
                        {
                          label: t("Show in folder", "Показать в папке"),
                          icon: "folder",
                          onSelect: () =>
                            void codeApi.reveal(project.id, path).catch(failed),
                        } as const,
                      ]),
                ] as const)),
          ]}
        />
      </header>
      {open && (
        <div className="gx-diff-body">
          {error !== null ? (
            <Problem
              text={explain(error)}
              onRetry={() => setAttempt((value) => value + 1)}
            />
          ) : loaded ? (
            <DiffBody
              diff={loaded.diff}
              path={path}
              full={full}
              rest={state === "changed" || state === "renamed"}
              content={content}
              onLoad={loadContent}
            />
          ) : (
            <Loading rows={4} shape="source" />
          )}
        </div>
      )}
    </section>
  );
}

export function ChangesTab({
  project,
  onOpenFile,
}: {
  project: CodeProject;
  onOpenFile: (path: string) => void;
}) {
  const { t } = usePreferences();
  const explain = useExplain();
  const load = useCallback(
    () =>
      project.trusted
        ? codeApi.review(project.id)
        : Promise.resolve<CodeReview | null>(null),
    [project.id, project.trusted],
  );
  const { data: review, error, loading, reload } = useRemote(load);
  const [turn, setTurn] = useState(0);
  const refresh = useCallback(() => {
    setTurn((value) => value + 1);
    void reload();
  }, [reload]);
  const finished = useFinishedSteps();
  const seen = useRef(finished);
  useEffect(() => {
    if (seen.current === finished) return;
    seen.current = finished;
    refresh();
  }, [finished, refresh]);
  useEffect(() => {
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);
  const files = review?.files ?? [];
  const [touched, setTouched] = useState<ReadonlyMap<string, boolean>>(
    new Map(),
  );
  const isOpen = (path: string) => touched.get(path) ?? files.length <= FEW;
  const setAll = (open: boolean) =>
    setTouched(new Map(files.map(({ path }) => [path, open])));
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const needle = searching ? query.trim().toLowerCase() : "";
  const found = files.filter(({ path }) => path.toLowerCase().includes(needle));
  const [wrap, setWrap] = useState(
    () => localStorage.getItem(wrapKey) !== "off",
  );
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (searching) field.current?.querySelector("input")?.focus();
  }, [searching]);
  const empty = (title: string, text: string) => (
    <div className="gx-side-empty">
      <Icon name="changes" />
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  );
  if (error !== null)
    return (
      <div className="gx-diff-view">
        <Problem text={explain(error)} onRetry={refresh} />
      </div>
    );
  if (!project.trusted)
    return empty(
      t("The folder is not trusted yet", "Папка ещё не подтверждена"),
      t(
        "Changes appear after you trust the folder.",
        "Изменения появятся, когда вы подтвердите доверие к папке.",
      ),
    );
  if (!review)
    return (
      <div className="gx-diff-view">
        <Loading rows={7} shape="tree" />
      </div>
    );
  if (!review.git)
    return empty(
      t("No Git here", "Здесь нет Git"),
      t("There is no Git repository here.", "Здесь нет репозитория Git."),
    );
  return (
    <div className="gx-diff-view" data-wrap={wrap || undefined}>
      <header className="gx-diff-bar">
        <span
          className="gx-diff-branch"
          title={t(
            "Uncommitted changes in this branch",
            "Незакоммиченные изменения в этой ветке",
          )}
        >
          <Icon name="branch" />
          <span>{review.branch ?? project.name}</span>
        </span>
        {files.length > 0 && (
          <>
            <Counts added={review.added} removed={review.removed} />
            <small>
              {t(`Files: ${files.length}`, `Файлов: ${files.length}`)}
            </small>
          </>
        )}
        <span className="gx-grow" />
        {files.length > 1 && (
          <IconButton
            icon="search"
            label={t("Find a file", "Найти файл")}
            aria-pressed={searching}
            onClick={() => setSearching(!searching)}
          />
        )}
        <Menu
          trigger={<Icon name="more" />}
          className="gx-icon-button"
          label={t("Changes options", "Параметры изменений")}
          items={[
            {
              label: t("Expand all", "Развернуть все"),
              icon: "expand",
              disabled: !files.length,
              onSelect: () => setAll(true),
            },
            {
              label: t("Collapse all", "Свернуть все"),
              icon: "shrink",
              disabled: !files.length,
              onSelect: () => setAll(false),
            },
            "-",
            {
              label: wrap
                ? t("Do not wrap lines", "Не переносить строки")
                : t("Wrap lines", "Перенос строк"),
              icon: "wrap",
              onSelect: () => {
                localStorage.setItem(wrapKey, wrap ? "off" : "on");
                setWrap(!wrap);
              },
            },
            {
              label: t("Refresh", "Обновить"),
              icon: "retry",
              disabled: loading,
              onSelect: refresh,
            },
          ]}
        />
      </header>
      {searching && (
        <div
          ref={field}
          className="gx-diff-search"
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            setSearching(false);
          }}
        >
          <SearchField
            value={query}
            label={t("Find a file", "Найти файл")}
            onChange={setQuery}
          />
        </div>
      )}
      {files.length === 0 ? (
        empty(
          t("No changes", "Изменений нет"),
          t(
            "Files that you or Genyxo change appear here.",
            "Здесь появятся файлы, которые измените вы или Genyxo.",
          ),
        )
      ) : (
        <div className="gx-diff-list">
          {found.map((file) => (
            <ChangedFile
              key={file.path}
              project={project}
              file={file}
              open={isOpen(file.path)}
              version={`${turn}:${file.added}:${file.removed}`}
              onToggle={() =>
                setTouched((now) =>
                  new Map(now).set(file.path, !isOpen(file.path)),
                )
              }
              onOpenFile={onOpenFile}
            />
          ))}
          {!found.length && (
            <div className="gx-diff-note">
              <p>{t("Nothing found", "Ничего не найдено")}</p>
              <Button onClick={() => setQuery("")}>
                {t("Clear the search", "Очистить поиск")}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
