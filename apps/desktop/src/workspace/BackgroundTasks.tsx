import { useCallback, useEffect, useRef, useState } from "react";
import { spentTime } from "./chat-work";
import { codeApi, type CodeTask } from "./code-api";
import { usePreferences } from "./preferences-context";
import { isRunning, refreshTasks, useTasks } from "./task-board";
import { Button, Icon, IconButton, Spinner, useFeedback } from "./ui";
import { useExplain } from "./use-code-explain";
import { useRemote } from "./use-remote";

const page = 10;

function useClock(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

function useSpan() {
  const { t } = usePreferences();
  return (from: number, to: number) => spentTime(to - from, t("en", "ru"));
}

function Output({ task }: { task: CodeTask }) {
  const { t } = usePreferences();
  const { project, id } = task;
  const load = useCallback(
    () => codeApi.taskOutput(project, id),
    [id, project],
  );
  const { data, reload } = useRemote(load);
  const running = isRunning(task);
  const box = useRef<HTMLPreElement>(null);
  const pinned = useRef(true);
  useEffect(() => {
    if (!running) {
      void reload();
      return;
    }
    const timer = setInterval(() => void reload(), 1_000);
    return () => clearInterval(timer);
  }, [reload, running]);
  useEffect(() => {
    if (pinned.current && box.current)
      box.current.scrollTop = box.current.scrollHeight;
  }, [data]);
  return (
    <pre
      ref={box}
      className="gx-output"
      tabIndex={0}
      onScroll={({ currentTarget }) => {
        pinned.current =
          currentTarget.scrollHeight -
            currentTarget.scrollTop -
            currentTarget.clientHeight <
          24;
      }}
    >
      {data?.trim() ||
        (data === null || running
          ? t("No output yet", "Вывода пока нет")
          : t("No output", "Без вывода"))}
    </pre>
  );
}

function TaskRow({ task, now }: { task: CodeTask; now: number }) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const span = useSpan();
  const [open, setOpen] = useState(false);
  const [stopping, setStopping] = useState(false);
  const running = isRunning(task);
  const failed = !running && !task.stopped && task.exitCode !== 0;
  const time = span(task.startedAt, task.finishedAt ?? now);
  return (
    <li
      className="gx-task"
      data-state={running ? "running" : failed ? "failed" : "done"}
    >
      <div>
        <button
          type="button"
          aria-expanded={open}
          title={task.command}
          onClick={() => setOpen(!open)}
        >
          {running && <Spinner />}
          <span>{task.title}</span>
          <Icon name="right" />
        </button>
        <small>
          {failed
            ? t("Failed", "Ошибка")
            : task.stopped
              ? t("Stopped", "Остановлена")
              : time}
        </small>
        {running && (
          <Button
            busy={stopping}
            onClick={() => {
              setStopping(true);
              codeApi
                .taskStop(task.project, task.id)
                .then(refreshTasks)
                .catch((error: unknown) =>
                  notify(explain(error), { tone: "error" }),
                )
                .finally(() => setStopping(false));
            }}
          >
            {t("Stop", "Остановить")}
          </Button>
        )}
      </div>
      {open && (
        <>
          {task.title !== task.command && (
            <pre className="gx-command">{task.command}</pre>
          )}
          <Output task={task} />
          {!running && (
            <p>
              {time}
              {task.exitCode !== null &&
                ` · ${t("exit code", "код выхода")} ${task.exitCode}`}
            </p>
          )}
        </>
      )}
    </li>
  );
}

export function BackgroundTasks() {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const tasks = useTasks();
  const [count, setCount] = useState(page);
  const [folded, setFolded] = useState(false);
  const running = tasks.filter(isRunning);
  const finished = tasks.filter((task) => !isRunning(task));
  const now = useClock(running.length > 0);
  if (!tasks.length)
    return (
      <div className="gx-side-empty">
        <Icon name="tasks" />
        <p>
          {t(
            "Long commands that the agent runs while it keeps working will appear here.",
            "Здесь появятся долгие команды, которые агент запускает и работает дальше.",
          )}
        </p>
      </div>
    );
  return (
    <div className="gx-panel gx-tasks">
      <div className="gx-panel-body">
        {running.length > 0 && (
          <section>
            <h3>
              {t("Running", "Выполняются")} {running.length}
            </h3>
            <ul>
              {running.map((task) => (
                <TaskRow key={task.id} task={task} now={now} />
              ))}
            </ul>
          </section>
        )}
        {finished.length > 0 && (
          <section>
            <header>
              <h3>
                <button
                  type="button"
                  aria-expanded={!folded}
                  onClick={() => setFolded(!folded)}
                >
                  {t("Finished", "Завершённые")} {finished.length}
                  <Icon name="down" />
                </button>
              </h3>
              <IconButton
                icon="trash"
                label={t("Clear finished", "Очистить завершённые")}
                onClick={() =>
                  void codeApi
                    .tasksClear()
                    .then(refreshTasks)
                    .catch((error: unknown) =>
                      notify(explain(error), { tone: "error" }),
                    )
                }
              />
            </header>
            {!folded && (
              <ul>
                {finished.slice(0, count).map((task) => (
                  <TaskRow key={task.id} task={task} now={now} />
                ))}
              </ul>
            )}
            {!folded && finished.length > count && (
              <button
                type="button"
                className="gx-show-more"
                onClick={() => setCount(count + page)}
              >
                {t("Show more", "Показать ещё")}
              </button>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
