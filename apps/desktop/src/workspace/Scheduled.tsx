import { useState } from "react";
import { api } from "./api";
import { useWorkspace } from "./app-context";
import { repeats, type Repeat, type Task } from "./contracts";
import { usePreferences } from "./preferences-context";
import {
  Button,
  Dialog,
  Empty,
  Icon,
  Loading,
  Menu,
  Page,
  Switch,
  useFeedback,
} from "./ui";
import { useRemote } from "./use-remote";

const today = () => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function useSummary() {
  const { t, locale } = usePreferences();
  return (task: Task) => {
    const date = task.date ? new Date(`${task.date}T00:00:00`) : null;
    const at = t(`at ${task.time}`, `в ${task.time}`);
    switch (task.repeat) {
      case "daily":
        return t(`Every day ${at}`, `Каждый день ${at}`);
      case "weekdays":
        return t(`On weekdays ${at}`, `По будням ${at}`);
      case "weekly":
        return `${date?.toLocaleDateString(locale, { weekday: "long" }) ?? ""} · ${t("weekly", "каждую неделю")} ${at}`;
      case "monthly":
        return t(
          `Monthly on day ${date?.getDate() ?? 1} ${at}`,
          `Каждый месяц ${date?.getDate() ?? 1}-го числа ${at}`,
        );
      default:
        return `${date?.toLocaleDateString(locale, { day: "numeric", month: "long" }) ?? ""} ${at}`;
    }
  };
}

function TaskForm({
  task,
  onClose,
  onSaved,
}: {
  task: Task | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, explain } = usePreferences();
  const [title, setTitle] = useState(task?.title ?? "");
  const [prompt, setPrompt] = useState(task?.prompt ?? "");
  const [repeat, setRepeat] = useState<Repeat>(task?.repeat ?? "daily");
  const [time, setTime] = useState(task?.time ?? "09:00");
  const [date, setDate] = useState(task?.date || today());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names: Record<Repeat, string> = {
    once: t("Once", "Один раз"),
    daily: t("Every day", "Каждый день"),
    weekdays: t("Weekdays", "По будням"),
    weekly: t("Every week", "Каждую неделю"),
    monthly: t("Every month", "Каждый месяц"),
  };
  const dated = repeat !== "daily" && repeat !== "weekdays";
  return (
    <Dialog
      title={
        task ? t("Edit task", "Изменить задачу") : t("New task", "Новая задача")
      }
      onClose={onClose}
    >
      {(close) => (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (saving || !title.trim() || !prompt.trim()) return;
            setSaving(true);
            setError(null);
            api
              .saveTask({
                ...(task ? { id: task.id } : {}),
                title: title.trim(),
                prompt: prompt.trim(),
                repeat,
                time,
                date,
                timezone: task?.timezone || zone(),
              })
              .then(() => {
                close();
                onSaved();
              })
              .catch((failure: unknown) => {
                setError(explain(failure));
                setSaving(false);
              });
          }}
        >
          <label className="gx-field">
            <span>{t("Name", "Название")}</span>
            <input
              className="gx-input"
              data-autofocus
              value={title}
              maxLength={100}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="gx-field">
            <span>{t("What to do", "Что сделать")}</span>
            <textarea
              className="gx-input"
              rows={4}
              value={prompt}
              maxLength={2_000}
              placeholder={t(
                "Collect the main AI news of the day",
                "Собери главные новости об ИИ за день",
              )}
              onChange={(event) => setPrompt(event.target.value)}
            />
          </label>
          <div className="gx-fields">
            <label className="gx-field">
              <span>{t("Repeat", "Повтор")}</span>
              <select
                className="gx-input"
                value={repeat}
                onChange={(event) => setRepeat(event.target.value as Repeat)}
              >
                {repeats.map((item) => (
                  <option key={item} value={item}>
                    {names[item]}
                  </option>
                ))}
              </select>
            </label>
            {dated && (
              <label className="gx-field">
                <span>
                  {repeat === "once" ? t("Date", "Дата") : t("From", "Начиная с")}
                </span>
                <input
                  className="gx-input"
                  type="date"
                  required
                  value={date}
                  min={task ? undefined : today()}
                  onChange={(event) => setDate(event.target.value)}
                />
              </label>
            )}
            <label className="gx-field">
              <span>{t("Time", "Время")}</span>
              <input
                className="gx-input"
                type="time"
                required
                value={time}
                onChange={(event) => setTime(event.target.value)}
              />
            </label>
          </div>
          {error && (
            <p className="gx-field-error" role="alert">
              {error}
            </p>
          )}
          <footer className="gx-dialog-actions">
            <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
            <Button
              tone="primary"
              type="submit"
              busy={saving}
              disabled={!title.trim() || !prompt.trim()}
            >
              {task ? t("Save", "Сохранить") : t("Create", "Создать")}
            </Button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}

export function ScheduledView() {
  const { t, explain } = usePreferences();
  const { notify, report, confirm } = useFeedback();
  const { openConversation } = useWorkspace();
  const { data, error, loading, reload, change } = useRemote(api.tasks);
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const summary = useSummary();
  const failed = (retry?: () => void) => (reason: unknown) => {
    report(reason, retry);
    void reload();
  };
  const toggle = (task: Task, active: boolean) => {
    const status = active ? "active" : "paused";
    change((page) => ({
      ...page,
      items: page.items.map((item) =>
        item.id === task.id ? { ...item, status } : item,
      ),
    }));
    void api
      .saveTask({
        id: task.id,
        title: task.title,
        prompt: task.prompt,
        repeat: task.repeat,
        time: task.time,
        date: task.date,
        timezone: task.timezone,
        status,
      })
      .catch(failed(() => toggle(task, active)));
  };
  return (
    <Page
      title={t("Scheduled", "По расписанию")}
      lead={t(
        "Genyxo runs these requests on the server, even when the app is closed.",
        "Genyxo выполняет эти запросы на сервере, даже когда приложение закрыто.",
      )}
      action={
        <Button tone="primary" icon="plus" onClick={() => setEditing("new")}>
          {t("New task", "Новая задача")}
        </Button>
      }
    >
      {loading && !data && <Loading />}
      {error !== null && (
        <Empty
          title={t("Tasks did not load", "Задачи не загрузились")}
          text={explain(error)}
          action={
            <Button onClick={() => void reload()}>
              {t("Try again", "Повторить")}
            </Button>
          }
        />
      )}
      {error === null && data?.items.length === 0 && (
        <Empty
          title={t("No tasks yet", "Задач пока нет")}
          text={t(
            "For example, a news digest every weekday morning.",
            "Например, сводка новостей каждое буднее утро.",
          )}
        />
      )}
      {data && data.items.length > 0 && (
        <ul className="gx-list">
          {data.items.map((task) => (
            <li key={task.id}>
              <button
                type="button"
                className="gx-list-main"
                onClick={() => setEditing(task)}
              >
                <span>
                  <strong>{task.title}</strong>
                  <small>
                    {task.running
                      ? t("Running now", "Выполняется")
                      : task.status === "completed"
                        ? t("Completed", "Выполнена")
                        : summary(task)}
                  </small>
                  {task.lastError && (
                    <small className="is-error">{task.lastError}</small>
                  )}
                </span>
              </button>
              {task.status !== "completed" && (
                <Switch
                  label={t(`Active: ${task.title}`, `Включена: ${task.title}`)}
                  checked={task.status === "active"}
                  onChange={(active) => toggle(task, active)}
                />
              )}
              <Menu
                className="gx-icon-button"
                label={t(`Actions: ${task.title}`, `Действия: ${task.title}`)}
                title={t("Actions", "Действия")}
                trigger={<Icon name="more" />}
                items={[
                  {
                    label: t("Run now", "Выполнить сейчас"),
                    icon: "play",
                    disabled: task.running,
                    onSelect: () =>
                      void api
                        .runTask(task.id)
                        .then(() => {
                          notify(t("Task started", "Задача запущена"));
                          return reload();
                        })
                        .catch(failed()),
                  },
                  ...(task.conversationId
                    ? [
                        {
                          label: t("Open results", "Открыть результаты"),
                          icon: "compose" as const,
                          onSelect: () =>
                            openConversation({
                              id: task.conversationId!,
                              title: task.title,
                              projectId: null,
                            }),
                        },
                      ]
                    : []),
                  "-",
                  {
                    label: t("Delete", "Удалить"),
                    icon: "trash",
                    danger: true,
                    onSelect: () =>
                      confirm({
                        title: t("Delete task?", "Удалить задачу?"),
                        text: t(
                          `“${task.title}” will stop and be deleted permanently.`,
                          `«${task.title}» остановится и удалится без возможности восстановления.`,
                        ),
                        action: t("Delete", "Удалить"),
                        onConfirm: function remove() {
                          void api
                            .deleteTask(task.id)
                            .then(reload)
                            .catch(failed(remove));
                        },
                      }),
                  },
                ]}
              />
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <TaskForm
          task={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => void reload()}
        />
      )}
    </Page>
  );
}
