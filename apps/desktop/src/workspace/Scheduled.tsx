import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { useWorkspace } from "./app-context";
import { byName, byNextRun, filterGroup, includesText } from "./catalog-filters";
import { repeats, type Repeat, type Task, type TaskNotify } from "./contracts";
import { usePreferences } from "./preferences-context";
import { useSignal } from "./signals";
import { TaskMenu } from "./TaskMenu";
import {
  Button,
  Choice,
  Dialog,
  Empty,
  FilterMenu,
  Icon,
  IconButton,
  Loading,
  Menu,
  NoMatches,
  Page,
  SearchButton,
  Switch,
  useFeedback,
  type IconName,
} from "./ui";
import { SelectBox, SelectionBar, useSelection } from "./selection";
import { TaskRuns } from "./TaskRuns";
import { usePins } from "./use-pins";
import { useKept } from "./use-kept";
import { useRemote } from "./use-remote";
import { today, useRepeatNames, useScheduleSummary } from "./schedule-words";

type Draft = Pick<
  Task,
  "title" | "prompt" | "repeat" | "time" | "date" | "timezone"
> &
  Partial<Pick<Task, "model" | "projectId" | "newChat" | "notify">>;
const timezones = () => [
  ...new Set([zone(), "UTC", ...Intl.supportedValuesOf("timeZone")]),
];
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
  const { models, projects } = useWorkspace();
  const [timezone, setTimezone] = useState(draft?.timezone || zone());
  const [zones] = useState(timezones);
  const [model, setModel] = useState(draft?.model ?? "");
  const [projectId, setProjectId] = useState(String(draft?.projectId ?? ""));
  const [newChat, setNewChat] = useState(draft?.newChat ?? false);
  const [notice, setNotice] = useState<TaskNotify>(draft?.notify ?? "all");
  const [advanced, setAdvanced] = useState(
    Boolean(draft?.projectId || draft?.newChat || notice !== "all"),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names = useRepeatNames();
  const dated = repeat !== "daily" && repeat !== "weekdays";
  return (
    <Dialog
      className="gx-task-dialog"
      title={
        task ? t("Edit task", "Изменить задачу") : t("New task", "Новая задача")
      }
      onClose={onClose}
    >
      {(close) => (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (saving || !prompt.trim()) return;
            setSaving(true);
            setError(null);
            api
              .saveTask({
                ...(task ? { id: task.id } : {}),
                title: title.trim() || prompt.trim().split("\n")[0].slice(0, 80),
                prompt: prompt.trim(),
                repeat,
                time,
                date,
                timezone,
                ...(model ? { model } : {}),
                projectId: projectId ? Number(projectId) : null,
                newChat,
                notify: notice,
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
              maxLength={80}
              placeholder={t("Morning briefing", "Утренняя сводка")}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <div className="gx-field">
            <label htmlFor="gx-task-prompt">
              {t("What to do", "Что сделать")}
            </label>
            <div className="gx-input gx-brief">
            <textarea
              id="gx-task-prompt"
              rows={4}
              value={prompt}
              maxLength={4_000}
              placeholder={t(
                "Collect the main AI news of the day",
                "Собери главные новости об ИИ за день",
              )}
              onChange={(event) => setPrompt(event.target.value)}
            />
            {models && (
              <Choice
                label={t("Model", "Модель")}
                value={model}
                onChange={setModel}
                options={[
                  { id: "", label: t("Default model", "Модель по умолчанию") },
                  ...models.items
                    .filter((item) => item.id !== models.auto)
                    .map((item) => ({ id: item.id, label: item.label })),
                ]}
              />
            )}
            </div>
          </div>
          <div className="gx-options">
            <div>
              <span>{t("Repeat", "Повтор")}</span>
              <Choice
                label={t("Repeat", "Повтор")}
                value={repeat}
                options={repeats.map((id) => ({ id, label: names[id] }))}
                onChange={setRepeat}
              />
            </div>
            {dated && (
              <label>
                <span>
                  {repeat === "once"
                    ? t("Date", "Дата")
                    : t("From", "Начиная с")}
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
            <label>
              <span>{t("Time", "Время")}</span>
              <input
                className="gx-input"
                type="time"
                required
                value={time}
                onChange={(event) => setTime(event.target.value)}
              />
            </label>
            <label>
              <span>{t("Time zone", "Часовой пояс")}</span>
              <select
                className="gx-input"
                value={timezone}
                onChange={(event) => setTimezone(event.target.value)}
              >
                {[...new Set([timezone, ...zones])].map((id) => (
                  <option key={id} value={id}>
                    {id.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            type="button"
            className="gx-disclosure"
            aria-expanded={advanced}
            onClick={() => setAdvanced(!advanced)}
          >
            {t("Advanced", "Дополнительно")}
            <Icon name="down" />
          </button>
          {advanced && (
            <div className="gx-options">
              <div>
                <span>{t("Project", "Проект")}</span>
                <Choice
                  label={t("Project", "Проект")}
                  value={projectId}
                  onChange={setProjectId}
                  options={[
                    { id: "", label: t("No project", "Без проекта") },
                    ...(projects ?? [])
                      .filter((item) => !item.archived)
                      .map((item) => ({ id: String(item.id), label: item.name })),
                  ]}
                />
              </div>
              <div>
                <span>
                  {t("New chat for every run", "Новый чат для каждого запуска")}
                  <small>
                    {t(
                      "Otherwise all answers collect in one chat",
                      "Иначе все ответы собираются в одном чате",
                    )}
                  </small>
                </span>
                <Switch
                  label={t("New chat for every run", "Новый чат для каждого запуска")}
                  checked={newChat}
                  onChange={setNewChat}
                />
              </div>
              <div>
                <span>{t("Notifications", "Уведомления")}</span>
                <Choice
                  label={t("Notifications", "Уведомления")}
                  value={notice}
                  onChange={setNotice}
                  options={[
                    { id: "all", label: t("Every run", "О каждом запуске") },
                    { id: "errors", label: t("Only errors", "Только об ошибках") },
                    { id: "none", label: t("Off", "Выключены") },
                  ]}
                />
              </div>
            </div>
          )}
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
              disabled={!prompt.trim()}
            >
              {task ? t("Save", "Сохранить") : t("Create", "Создать")}
            </Button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}

export function ScheduledView({ initial }: { initial?: string }) {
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
  const samples = useRef<HTMLElement>(null);
  const [seeking, setSeeking] = useState(false);
  const pins = usePins("task");
  const summary = useScheduleSummary();
  const [query, setQuery] = useKept("tasks.query", "", initial);
  const [status, setStatus] = useKept<Task["status"] | "all">("tasks.status", "all");
  const [kind, setKind] = useKept<"all" | "recurring" | "once">("tasks.kind", "all");
  const [sort, setSort] = useKept<"next" | "name">("tasks.sort", "next");
  useSignal("schedule", (way) => {
    if (way !== "templates") return create();
    setQuery("");
    setStatus("all");
    setKind("all");
    setSeeking(true);
  });
  useEffect(() => {
    if (!seeking || !samples.current) return;
    setSeeking(false);
    samples.current.scrollIntoView({ block: "start" });
    samples.current
      .querySelector<HTMLElement>("button")
      ?.focus({ preventScroll: true });
  }, [data, seeking, query, status, kind]);
  const found = (data?.items ?? [])
    .filter(
      (task) =>
        (status === "all" || task.status === status) &&
        (kind === "all" || (task.repeat === "once") === (kind === "once")) &&
        includesText(query, task.title, task.prompt),
    )
    .sort(sort === "name" ? byName((task) => task.title) : byNextRun);
  const shown = pins.first(found, (task) => task.id);
  const selection = useSelection(shown);
  const [history, setHistory] = useState<Task | null>(null);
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
  const switchAll = (active: boolean) => {
    for (const task of selection.chosen)
      if (task.status === (active ? "paused" : "active")) toggle(task, active);
    selection.clear();
  };
  const removeAll = () => {
    const { chosen } = selection;
    confirm({
      title: t(
        `Delete tasks: ${chosen.length}?`,
        `Удалить задачи: ${chosen.length}?`,
      ),
      text: t(
        "They will stop and be deleted permanently.",
        "Они остановятся и удалятся без возможности восстановления.",
      ),
      action: t("Delete", "Удалить"),
      onConfirm: () =>
        void Promise.allSettled(
          chosen.map(({ id }) => api.deleteTask(id)),
        ).then((results) => {
          const failure = results.find((item) => item.status === "rejected");
          if (failure) report(failure.reason);
          selection.clear();
          void reload();
        }),
    });
  };
  return (
    <Page
      keep="scheduled"
      ready={data !== null}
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
                t("Schedule", "Расписание"),
                kind,
                [
                  ["all", t("Any", "Любое")],
                  ["recurring", t("Recurring", "Регулярные")],
                  ["once", t("One-time", "Разовые")],
                ],
                setKind,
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
          <TaskMenu className="gx-button is-primary" named />
        </div>
      }
    >
      {loading && !data && <Loading rows={6} shape="tasks" />}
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
        <div className="gx-intro">
          <span className="gx-fan" aria-hidden="true">
            <i>
              <Icon name="chat" />
            </i>
            <i>
              <Icon name="clock" />
            </i>
            <i>
              <Icon name="check" />
            </i>
          </span>
          <h2>{t("Put routine on a schedule", "Отдайте рутину расписанию")}</h2>
          <p>
            {t(
              "Genyxo runs the request on time and sends you the answer. Start from a template or describe your own.",
              "Genyxo выполнит запрос вовремя и пришлёт ответ. Начните с шаблона или опишите свою задачу.",
            )}
          </p>
          <Button tone="primary" onClick={() => create()}>
            {t("New task", "Новая задача")}
          </Button>
        </div>
      )}
      {data && data.items.length > 0 && shown.length === 0 && (
        <NoMatches
          onReset={() => {
            setQuery("");
            setStatus("all");
            setKind("all");
          }}
        />
      )}
      {shown.length > 0 && (
        <ul
          className="gx-list is-picking"
          data-selecting={selection.selecting || undefined}
        >
          {shown.map((task) => (
            <li
              key={task.id}
              data-selected={selection.has(task.id) || undefined}
            >
              <SelectBox
                id={task.id}
                name={task.title}
                selection={selection}
              />
              <button
                type="button"
                className="gx-list-main"
                onClick={() =>
                  selection.selecting ? selection.toggle(task.id) : edit(task)
                }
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
                    label: t("Run history", "История запусков"),
                    icon: "clock",
                    onSelect: () => setHistory(task),
                  },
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
      <SelectionBar selection={selection}>
        {selection.chosen.some((task) => task.status === "paused") && (
          <IconButton
            icon="play"
            label={t("Resume", "Возобновить")}
            onClick={() => switchAll(true)}
          />
        )}
        {selection.chosen.some((task) => task.status === "active") && (
          <IconButton
            icon="pause"
            label={t("Pause", "Поставить на паузу")}
            onClick={() => switchAll(false)}
          />
        )}
        <IconButton
          icon="trash"
          label={t("Delete", "Удалить")}
          onClick={removeAll}
        />
      </SelectionBar>
      {history && (
        <TaskRuns
          key={history.id}
          task={history}
          onClose={() => setHistory(null)}
        />
      )}
      {error === null && data && query === "" && status === "all" && kind === "all" && (
        <section ref={samples} className="gx-card-group">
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
