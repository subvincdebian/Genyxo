import { useCallback } from "react";
import { buildHunks, type PatchHunk } from "../patch-review/diff";
import {
  applyEdit,
  label,
  matchEol,
  needsApproval,
  type Action,
} from "./code-agent";
import { codeApi, CodeFailure, type CodeProject } from "./code-api";
import { locate, targetOf } from "./code-folders";
import { codeStore } from "./code-instance";
import type { Step } from "./code-store";
import { Markdown } from "./Markdown";
import { usePreferences } from "./preferences-context";
import {
  Button,
  Icon,
  IconButton,
  Loading,
  Problem,
  Spinner,
  useFeedback,
  type IconName,
} from "./ui";
import { useExplain } from "./use-code-explain";
import { useRemote } from "./use-remote";

function Hunks({ hunks }: { hunks: readonly PatchHunk[] }) {
  return (
    <pre className="gx-diff" tabIndex={0}>
      {hunks.map((hunk, index) => (
        <span key={hunk.id} className="gx-hunk">
          {index > 0 && <i>⋯</i>}
          {hunk.lines.map((line, row) => (
            <span key={row} className={`is-${line.kind}`}>
              <b>{line.newLine ?? line.oldLine}</b>
              {line.text || " "}
            </span>
          ))}
        </span>
      ))}
    </pre>
  );
}

export function GitDiff({ source }: { source: string }) {
  const lines = source.replace(/\n$/, "").split("\n");
  const start = Math.max(
    0,
    lines.findIndex((line) => line.startsWith("@@")),
  );
  return (
    <pre className="gx-diff" tabIndex={0}>
      <span className="gx-hunk">
        {lines.slice(start).map((line, index) => (
          <span
            key={index}
            className={
              line.startsWith("+")
                ? "is-add"
                : line.startsWith("-")
                  ? "is-remove"
                  : line.startsWith("@@")
                    ? "is-place"
                    : "is-context"
            }
          >
            {line || " "}
          </span>
        ))}
      </span>
    </pre>
  );
}

function ChangePreview({
  project,
  path,
  action,
}: {
  project: string;
  path: string;
  action: Extract<Action, { tool: "edit" | "write" }>;
}) {
  const { t } = usePreferences();
  const explain = useExplain();
  const load = useCallback(async () => {
    const before = await codeApi.read(project, path).catch((error: unknown) => {
      if (
        action.tool === "write" &&
        error instanceof CodeFailure &&
        error.code === "missing"
      )
        return null;
      throw error;
    });
    const next =
      action.tool === "edit"
        ? applyEdit(before?.content ?? "", action.search, action.replace)
        : {
            content: before
              ? matchEol(before.content, action.content)
              : action.content,
          };
    if ("error" in next) return null;
    let cells = 0;
    try {
      return buildHunks(
        action.path,
        before?.content ?? "",
        next.content,
        (size) => {
          cells += size;
          if (cells > 4_000_000) throw new Error("large");
        },
      );
    } catch {
      return buildHunks(action.path, "", next.content, () => {});
    }
  }, [action, path, project]);
  const { data, error, loading, reload } = useRemote(load);
  if (loading) return <Loading rows={5} shape="source" />;
  if (error !== null)
    return <Problem text={explain(error)} onRetry={() => void reload()} />;
  if (!data)
    return (
      <p className="gx-field-error">
        {t(
          "The text to replace was not found in the file.",
          "Заменяемый фрагмент не найден в файле.",
        )}
      </p>
    );
  return data.length ? (
    <Hunks hunks={data} />
  ) : (
    <p className="gx-block-text">{t("No changes.", "Изменений нет.")}</p>
  );
}

export const actionIcons: Readonly<Record<Action["tool"], IconName>> = {
  list: "folder",
  read: "file",
  search: "search",
  edit: "pencil",
  write: "pencil",
  run: "terminal",
  task: "tasks",
  remember: "memory",
  agent: "agent",
  goal: "target",
  invalid: "info",
};

export function ActionRow({
  chatKey,
  project,
  action,
  id,
  index,
  step,
  open,
  parts,
}: {
  chatKey: string;
  project: CodeProject | null;
  parts: readonly CodeProject[];
  action: Action;
  id: string;
  index: number;
  step: Step | undefined;
  open: boolean;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const names: Record<Action["tool"], string> = {
    list: t("Folder", "Папка"),
    read: t("Read", "Чтение"),
    search: t("Search", "Поиск"),
    edit: t("Edit", "Правка"),
    write: t("File", "Файл"),
    run: t("Command", "Команда"),
    task: t("Background task", "Фоновая задача"),
    remember: t("Remembered", "Запомнено"),
    agent: t("Subagent", "Субагент"),
    goal: t("Goal", "Цель"),
    invalid: t("Unclear action", "Непонятное действие"),
  };
  const target = project && targetOf(project, parts, action);
  const state = step?.state ?? (open ? "waiting" : "past");
  const asking =
    open && state === "waiting" && needsApproval(action, target?.mode ?? "ask");
  const change = action.tool === "edit" || action.tool === "write";
  const output = step?.output ?? "";
  const body = asking ? (
    change ? (
      <ChangePreview
        project={target?.id ?? ""}
        path={project ? locate(project, parts, action.path).path : action.path}
        action={action}
      />
    ) : (
      <pre className="gx-command">{label(action)}</pre>
    )
  ) : change ? (
    <pre className="gx-output">
      {action.tool === "edit" ? action.replace : action.content}
    </pre>
  ) : output && action.tool === "agent" ? (
    <div className="gx-step-report">
      <Markdown source={output} />
    </div>
  ) : output ? (
    <pre className="gx-output">{output}</pre>
  ) : null;
  const summary = (
    <>
      <Icon name={actionIcons[action.tool]} />
      <span>
        {action.tool === "run" && action.background
          ? t("In the background", "В фоне")
          : names[action.tool]}
      </span>
      <code>{label(action)}</code>
      <span className="gx-step-state">
        {state === "running" && <Spinner />}
        {state === "done" && <Icon name="check" />}
        {state === "failed" && t("Failed", "Ошибка")}
        {state === "rejected" &&
          (output === "undone"
            ? t("Undone", "Отменено")
            : t("Rejected", "Отклонено"))}
      </span>
    </>
  );
  return (
    <div className="gx-step" data-state={state} data-asking={asking}>
      {asking || !body ? (
        <div className="gx-step-head">{summary}</div>
      ) : (
        <details>
          <summary className="gx-step-head">{summary}</summary>
          {body}
        </details>
      )}
      {asking && (
        <>
          {body}
          <footer>
            <small>
              {action.tool === "run"
                ? project?.host
                  ? t(
                      `Runs on ${project.host} with your account, without isolation`,
                      `Выполнится на ${project.host} под вашей учётной записью, без изоляции`,
                    )
                  : t(
                      "Runs with your Windows rights, without isolation",
                      "Выполнится с вашими правами Windows, без изоляции",
                    )
                : action.tool === "remember"
                  ? t(
                      "New chats of this folder will see this note",
                      "Эту заметку увидят новые чаты папки",
                    )
                  : t("You can undo this later", "Потом можно отменить")}
            </small>
            <Button onClick={() => codeStore.reject(chatKey, index)}>
              {t("Reject", "Отклонить")}
            </Button>
            <Button
              tone="primary"
              onClick={() => codeStore.approve(chatKey, index)}
            >
              {action.tool === "run"
                ? t("Run", "Выполнить")
                : action.tool === "remember"
                  ? t("Save", "Сохранить")
                  : t("Apply", "Применить")}
            </Button>
          </footer>
        </>
      )}
      {state === "running" && action.tool === "run" && (
        <footer>
          <Button onClick={() => codeStore.cancel(id)}>
            {t("Stop", "Остановить")}
          </Button>
        </footer>
      )}
      {state === "running" && action.tool === "agent" && (
        <IconButton
          icon="stop"
          className="gx-undo"
          label={t("Stop the subagent", "Остановить субагента")}
          onClick={() => codeStore.cancel(id)}
        />
      )}
      {state === "done" && step?.undo && (
        <IconButton
          icon="undo"
          className="gx-undo"
          label={t("Undo this change", "Отменить эту правку")}
          onClick={() =>
            void codeStore
              .undo(chatKey, id)
              .catch((error: unknown) =>
                notify(explain(error), { tone: "error" }),
              )
          }
        />
      )}
    </div>
  );
}
