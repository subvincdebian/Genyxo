import { useState } from "react";
import { api } from "./api";
import { useWorkspace } from "./app-context";
import { byName, byNextRun, filterGroup, includesText } from "./catalog-filters";
import { repeats, type Repeat, type Task } from "./contracts";
import { usePreferences } from "./preferences-context";
import {
  Button,
  Dialog,
  Empty,
  FilterMenu,
  Icon,
  Loading,
  Menu,
  NoMatches,
  Page,
  SearchButton,
  Switch,
  useFeedback,
  type IconName,
} from "./ui";
import { usePins } from "./use-pins";
import { useRemote } from "./use-remote";

const today = (now = new Date()) => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};
type Draft = Omit<Task, "id" | "status" | "conversationId" | "nextRunAt" | "lastError" | "running">;
const nextWeekday = (weekday: number) => {
  const date = new Date();
  date.setDate(date.getDate() + ((weekday - date.getDay() + 7) % 7));
  return today(date);
};
function useTemplates(): readonly Readonly<{
  icon: IconName;
  hint: string;
  draft: Draft;
}>[] {
  const { t } = usePreferences();
  const make = (
    icon: IconName,
    hint: string,
    title: string,
    prompt: string,
    repeat: Repeat,
    time: string,
    date = today(),
  ) => ({
    icon,
    hint,
    draft: { title, prompt, repeat, time, date, timezone: zone() },
  });
  return [
    make(
      "chat",
      t("The day's main stories with sources", "Главные события дня с источниками"),
      t("Evening news digest", "Вечерняя сводка новостей"),
      t(
        "Search the web and give me the 5 most important news stories of the day, one or two sentences each, with sources.",
        "Найди в интернете 5 главных новостей дня. По одному-два предложения на каждую, с источниками.",
      ),
      "daily",
      "19:00",
    ),
    make(
      "spark",
      t("What happened in AI this week", "Что произошло в ИИ за неделю"),
      t("Weekly AI roundup", "Обзор ИИ за неделю"),
      t(
        "Search the web and summarise the most important AI and tech news of the past week: models, products and research, with sources.",
        "Найди в интернете и кратко изложи главные новости ИИ и технологий за неделю: модели, продукты, исследования. С источниками.",
      ),
      "weekly",
      "09:00",
      nextWeekday(1),
    ),
    make(
      "check",
      t("Three priorities for the day", "Три приоритета на день"),
      t("Morning plan", "План на утро"),
      t(
        "Help me plan the working day: ask what matters most today, suggest three priorities and a realistic order. Use my connected calendar if it is available.",
        "Помоги спланировать рабочий день: спроси, что сегодня важнее всего, предложи три приоритета и реальный порядок. Используй подключённый календарь, если он доступен.",
      ),
      "weekdays",
      "08:30",
    ),
    make(
      "clock",
      t("A short look back every Friday", "Короткий итог каждую пятницу"),
      t("Weekly review", "Итоги недели"),
      t(
        "Write a short template for my weekly review: what got done, what is stuck and what to do first on Monday. Ask me two clarifying questions.",
        "Составь короткий шаблон итогов недели: что сделано, что застряло и с чего начать в понедельник. Задай мне два уточняющих вопроса.",
      ),
      "weekly",
      "17:00",
      nextWeekday(5),
    ),
  ];
}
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
  draft = task,
  onClose,
  onSaved,
}: {
  task: Task | null;
  draft?: Draft | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, explain } = usePreferences();
  const [title, setTitle] = useState(draft?.title ?? "");
  const [prompt, setPrompt] = useState(draft?.prompt ?? "");
  const [repeat, setRepeat] = useState<Repeat>(draft?.repeat ?? "daily");
  const [time, setTime] = useState(draft?.time ?? "09:00");
  const [date, setDate] = useState(draft?.date || today());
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
                timezone: draft?.timezone || zone(),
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
  const [editing, setEditing] = useState<Readonly<{
    task: Task | null;
    draft: Draft | null;
  }> | null>(null);
  const edit = (task: Task) => setEditing({ task, draft: task });
  const create = (draft: Draft | null = null) =>
    setEditing({ task: null, draft });
  const templates = useTemplates();
  const pins = usePins("task");
  const summary = useSummary();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Task["status"] | "all">("all");
  const [sort, setSort] = useState<"next" | "name">("next");
  const found = (data?.items ?? [])
    .filter(
      (task) =>
        (status === "all" || task.status === status) &&
        includesText(query, task.title, task.prompt),
    )
    .sort(sort === "name" ? byName((task) => task.title) : byNextRun);
  const shown = pins.first(found, (task) => task.id);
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
        <div className="gx-tools">
          <SearchButton
            value={query}
            label={t("Search tasks", "Поиск задач")}
            onChange={setQuery}
          />
          <FilterMenu
            groups={[
              filterGroup(
                t("Status", "Статус"),
                status,
                [
                  ["all", t("All", "Все")],
                  ["active", t("Active", "Активные")],
                  ["paused", t("Paused", "На паузе")],
                  ["completed", t("Completed", "Завершённые")],
                ],
                setStatus,
              ),
              filterGroup(
                t("Sort by", "Сортировать по"),
                sort,
                [
                  ["next", t("Next run", "Ближайшему запуску")],
                  ["name", t("Name", "Названию")],
                ],
                setSort,
              ),
            ]}
          />
          <Button tone="primary" onClick={() => create()}>
            {t("New task", "Новая задача")}
          </Button>
        </div>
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
      {data && data.items.length > 0 && shown.length === 0 && (
        <NoMatches
          onReset={() => {
            setQuery("");
            setStatus("all");
          }}
        />
      )}
      {shown.length > 0 && (
        <ul className="gx-list">
          {shown.map((task) => (
            <li key={task.id}>
              <button
                type="button"
                className="gx-list-main"
                onClick={() => edit(task)}
              >
                <span>
                  <strong>
                    {task.title}
                    {pins.has(task.id) && <Icon name="pin" />}
                  </strong>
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
                  {
                    label: pins.has(task.id)
                      ? t("Unpin", "Открепить")
                      : t("Pin", "Закрепить"),
                    icon: "pin",
                    onSelect: () => pins.toggle(task.id, !pins.has(task.id)),
                  },
                  {
                    label: t("Duplicate", "Дублировать"),
                    icon: "copy",
                    onSelect: () =>
                      create({
                        ...task,
                        title: `${task.title.slice(0, 90)} ${t("copy", "копия")}`,
                        date: task.date < today() ? today() : task.date,
                      }),
                  },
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
      {error === null && data && query === "" && status === "all" && (
        <section className="gx-card-group">
          <h2>{t("Templates", "Шаблоны")}</h2>
          <ul className="gx-cards">
            {templates.map((item) => (
              <li key={item.draft.title} className="gx-card">
                <button
                  type="button"
                  className="gx-card-main"
                  onClick={() => create(item.draft)}
                >
                  <span className="gx-card-glyph">
                    <Icon name={item.icon} />
                  </span>
                  <span className="gx-card-text">
                    <strong>
                      <span>{item.draft.title}</span>
                    </strong>
                    <small>{item.hint}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {editing && (
        <TaskForm
          key={`${editing.task?.id}-${editing.draft?.title}`}
          task={editing.task}
          draft={editing.draft}
          onClose={() => setEditing(null)}
          onSaved={() => void reload()}
        />
      )}
    </Page>
  );
}
