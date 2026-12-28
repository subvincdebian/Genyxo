import { useCallback } from "react";
import { api } from "./api";
import { useWorkspace } from "./app-context";
import type { Task, TaskRun } from "./contracts";
import { Moment } from "./Moment";
import { usePreferences } from "./preferences-context";
import { Button, Dialog, Empty, Icon, Loading } from "./ui";
import { useRemote } from "./use-remote";

function useRunNote() {
  const { t, locale } = usePreferences();
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return (run: TaskRun) => {
    const seconds = Math.round(
      (Date.parse(run.finishedAt) - Date.parse(run.at)) / 1000,
    );
    const took =
      seconds > 0 &&
      (seconds < 60
        ? t(`${seconds} s`, `${seconds} с`)
        : t(`${Math.round(seconds / 60)} min`, `${Math.round(seconds / 60)} мин`));
    const cost =
      run.cost > 0 &&
      t(
        `${number.format(run.cost)} credits`,
        `Кредиты: ${number.format(run.cost)}`,
      );
    return [took, cost].filter(Boolean).join(" · ");
  };
}

export function TaskRuns({
  task,
  onClose,
}: {
  task: Task;
  onClose: () => void;
}) {
  const { t, explain } = usePreferences();
  const { openConversation } = useWorkspace();
  const load = useCallback(() => api.taskRuns(task.id), [task.id]);
  const { data, error, loading, reload } = useRemote(load);
  const note = useRunNote();
  return (
    <Dialog
      title={t("Run history", "История запусков")}
      className="gx-runs"
      onClose={onClose}
    >
      {(close) => (
        <>
          <p className="gx-dialog-text">{task.title}</p>
          {loading && !data && <Loading rows={4} shape="tasks" />}
          {error !== null && (
            <Empty
              title={t("Runs did not load", "Запуски не загрузились")}
              text={explain(error)}
              action={
                <Button onClick={() => void reload()}>
                  {t("Try again", "Повторить")}
                </Button>
              }
            />
          )}
          {data?.items.length === 0 && (
            <Empty
              title={t("No runs yet", "Запусков пока не было")}
              text={t(
                "The last 20 runs will appear here.",
                "Здесь появятся последние 20 запусков.",
              )}
            />
          )}
          {data && data.items.length > 0 && (
            <ul className="gx-list">
              {data.items.map((run) => {
                const id = run.conversationId;
                const body = (
                  <>
                    <Icon name={run.failed ? "warning" : "check"} />
                    <span>
                      <strong>
                        {run.failed
                          ? t("Could not run", "Не удалось выполнить")
                          : t("Done", "Готово")}
                      </strong>
                      {run.error ? (
                        <small className="is-error">{run.error}</small>
                      ) : (
                        note(run) && <small>{note(run)}</small>
                      )}
                    </span>
                    <Moment at={run.at} />
                  </>
                );
                return (
                  <li key={run.at}>
                    {id === null ? (
                      <div className="gx-list-main">{body}</div>
                    ) : (
                      <button
                        type="button"
                        className="gx-list-main"
                        title={t("Open the chat", "Открыть чат")}
                        onClick={() => {
                          close();
                          openConversation({
                            id,
                            title: task.title,
                            projectId: null,
                          });
                        }}
                      >
                        {body}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Dialog>
  );
}
