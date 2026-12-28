import { useMemo, useRef, useState, type ReactNode } from "react";
import type { AccountFile, Rated, SharedChat } from "../account-records";
import { api } from "../api";
import { download } from "../download-item";
import { chats, useWorkspace } from "../app-context";
import { handoff } from "../handoff-sync";
import { updateInteractions, useInteractions } from "../interactions";
import { openExternal } from "../Markdown";
import { usePreferences } from "../preferences-context";
import { saveFile } from "../save-file";
import { dayKey } from "../time-log";
import {
  Button,
  Icon,
  Segments,
  Spinner,
  Switch,
  useFeedback,
  type IconName,
} from "../ui";
import { useRemote } from "../use-remote";
import {
  collect,
  exportParts,
  render,
  type ExportFormat,
  type ExportPart,
} from "./export-data";
import { Deleted } from "./Deleted";
import { Loaded, Section, Setting, SubLink, useDates, useSize } from "./parts";
import { usePlace } from "./place";
import { Records, type Column, type Filter } from "./Records";
import { TextDialog } from "./TextDialog";
import { useOwnerCode } from "./use-owner-code";

const DAY = 86_400_000;
const MAX_EXPORT = 34_000_000;
const recent = (value: string, days: number) =>
  Date.now() - Date.parse(value) < days * DAY;

function useAgeFilter<T>(dateOf: (item: T) => string): Filter<T> {
  const { t } = usePreferences();
  const read = useRef(dateOf);
  return useMemo(
    () => ({
      id: "age",
      label: t("Date", "Дата"),
      options: [7, 30, 365].map((days) => ({
        id: String(days),
        label:
          days === 7
            ? t("Last week", "За неделю")
            : days === 30
              ? t("Last month", "За месяц")
              : t("Last year", "За год"),
        match: (item) => recent(read.current(item), days),
      })),
    }),
    [t],
  );
}

function useOpenChat() {
  const { openConversation, openSettings } = useWorkspace();
  return (id: number, title: string) => {
    openConversation({ id, title, projectId: null });
    openSettings(null);
  };
}

const sharedKey = (item: SharedChat) => String(item.id);
function SharedChats() {
  const { t } = usePreferences();
  const { moment } = useDates();
  const { notify, report } = useFeedback();
  const openChat = useOpenChat();
  const list = useRemote(api.sharedChats);
  const age = useAgeFilter<SharedChat>((item) => item.sharedAt);
  const untitled = t("New chat", "Новый чат");
  const columns = useMemo<readonly Column<SharedChat>[]>(
    () => [
      {
        id: "name",
        label: t("Chat", "Чат"),
        value: (item) => item.title || untitled,
        fixed: true,
      },
      {
        id: "date",
        label: t("Shared", "Открыт"),
        value: (item) => item.sharedAt,
        show: (item) => moment(item.sharedAt),
      },
      {
        id: "state",
        label: t("State", "Состояние"),
        value: (item) => (item.upToDate ? 1 : 0),
        show: (item) =>
          item.upToDate
            ? t("Up to date", "Актуален")
            : t("There are new messages", "Есть новые сообщения"),
      },
    ],
    [moment, t, untitled],
  );
  const filters = useMemo<readonly Filter<SharedChat>[]>(
    () => [
      {
        id: "state",
        label: t("State", "Состояние"),
        options: [
          {
            id: "fresh",
            label: t("Up to date", "Актуален"),
            match: (item) => item.upToDate,
          },
          {
            id: "old",
            label: t("There are new messages", "Есть новые сообщения"),
            match: (item) => !item.upToDate,
          },
        ],
      },
      age,
    ],
    [age, t],
  );
  const copy = (items: readonly SharedChat[]) =>
    navigator.clipboard
      .writeText(items.map(({ url }) => url).join("\n"))
      .then(() => notify(t("Link copied", "Ссылка скопирована")), report);
  const update = (item: SharedChat) =>
    api.shareConversation(item.id, "create").then(() => {
      notify(t("New messages are now visible", "Новые сообщения теперь видны"));
      return list.reload();
    }, report);
  async function revoke(items: readonly SharedChat[]) {
    const before = list.data;
    const gone = new Set(items.map(({ id }) => id));
    list.change((data) => ({
      ...data,
      items: data.items.filter(({ id }) => !gone.has(id)),
    }));
    const results = await Promise.allSettled(
      items.map(({ id }) => api.shareConversation(id, "delete")),
    );
    const failed = results.find((result) => result.status === "rejected");
    if (failed) {
      if (before) list.change(() => before);
      await list.reload();
      report(failed.reason);
    } else
      notify(t("The links no longer open", "Ссылки больше не открываются"), {
        action: {
          label: t("Share again", "Открыть снова"),
          run: () =>
            void Promise.allSettled(
              items.map(({ id }) => api.shareConversation(id, "create")),
            ).then(list.reload),
        },
      });
  }
  return (
    <Loaded source={list} rows={6}>
      {({ items }) => (
        <Records
          id="shared"
          label={t("Shared chats", "Общие чаты")}
          items={items}
          keyOf={sharedKey}
          nameOf={(item) => item.title || untitled}
          columns={columns}
          filters={filters}
          initial={{ sort: "date", down: true }}
          busy={list.loading}
          exportName="genyxo-shared"
          onOpen={(item) => openChat(item.id, item.title)}
          menu={(item) => [
            {
              label: t("Open the chat", "Открыть чат"),
              icon: "chat",
              onSelect: () => openChat(item.id, item.title),
            },
            {
              label: t("Open the page", "Открыть страницу"),
              icon: "external",
              onSelect: () => openExternal(item.url),
            },
            {
              label: t("Copy the link", "Скопировать ссылку"),
              icon: "link",
              onSelect: () => void copy([item]),
            },
            ...(item.upToDate
              ? []
              : [
                  {
                    label: t("Show new messages", "Показать новые сообщения"),
                    icon: "retry" as const,
                    onSelect: () => void update(item),
                  },
                ]),
            "-",
            {
              label: t("Close the link", "Закрыть ссылку"),
              icon: "trash",
              danger: true,
              onSelect: () => void revoke([item]),
            },
          ]}
          bulk={[
            {
              label: t("Copy", "Копировать"),
              icon: "link",
              run: (picked) => void copy(picked),
            },
            {
              label: t("Close links", "Закрыть ссылки"),
              icon: "trash",
              danger: true,
              run: (picked) => void revoke(picked),
            },
          ]}
          empty={t(
            "You have no shared chats. Use “Share” in a chat menu to make a link.",
            "Общих чатов нет. Ссылку можно сделать в меню чата, пункт «Поделиться».",
          )}
        />
      )}
    </Loaded>
  );
}

const fileKey = (item: AccountFile) => String(item.id);
const fileGroup = (item: AccountFile) =>
  /image|video/.test(item.type) ||
  /\.(png|jpe?g|webp|gif|svg|mp4)$/i.test(item.name)
    ? "image"
    : /code/.test(item.type)
      ? "code"
      : "document";
function Files() {
  const { t } = usePreferences();
  const { moment } = useDates();
  const size = useSize();
  const { notify, report, confirm } = useFeedback();
  const { navigate, openSettings } = useWorkspace();
  const openChat = useOpenChat();
  const list = useRemote(api.accountFiles);
  const age = useAgeFilter<AccountFile>((item) => item.createdAt);
  const columns = useMemo<readonly Column<AccountFile>[]>(
    () => [
      {
        id: "name",
        label: t("File", "Файл"),
        value: (item) => item.name,
        show: (item) => (
          <span className="gx-cell">
            <Icon
              name={
                fileGroup(item) === "document"
                  ? "file"
                  : (fileGroup(item) as IconName)
              }
            />
            <span>{item.name}</span>
          </span>
        ),
        fixed: true,
      },
      {
        id: "chat",
        label: t("Chat", "Чат"),
        value: (item) => item.chat ?? "",
        show: (item) => item.chat || "—",
        width: "minmax(5rem, 0.6fr)",
      },
      {
        id: "size",
        label: t("Size", "Размер"),
        value: (item) => item.bytes,
        show: (item) => size(item.bytes),
        end: true,
      },
      {
        id: "date",
        label: t("Added", "Добавлен"),
        value: (item) => item.createdAt,
        show: (item) => moment(item.createdAt),
      },
    ],
    [moment, size, t],
  );
  const filters = useMemo<readonly Filter<AccountFile>[]>(
    () => [
      {
        id: "type",
        label: t("Type", "Тип"),
        options: [
          { id: "image", label: t("Pictures and video", "Картинки и видео") },
          { id: "document", label: t("Documents", "Документы") },
          { id: "code", label: t("Code", "Код") },
        ].map((option) => ({
          ...option,
          match: (item) => fileGroup(item) === option.id,
        })),
      },
      {
        id: "size",
        label: t("Size", "Размер"),
        options: [
          {
            id: "small",
            label: t("Up to 100 KB", "До 100 КБ"),
            match: (item) => item.bytes < 102_400,
          },
          {
            id: "middle",
            label: t("100 KB to 1 MB", "От 100 КБ до 1 МБ"),
            match: (item) => item.bytes >= 102_400 && item.bytes < 1_048_576,
          },
          {
            id: "large",
            label: t("Over 1 MB", "Больше 1 МБ"),
            match: (item) => item.bytes >= 1_048_576,
          },
        ],
      },
      age,
    ],
    [age, t],
  );
  const view = (item: AccountFile) => {
    openSettings(null);
    navigate({ page: "library", find: item.name });
  };
  const remove = (items: readonly AccountFile[]) =>
    confirm({
      title:
        items.length === 1
          ? t("Delete the file?", "Удалить файл?")
          : t(
              `Delete files: ${items.length}?`,
              `Удалить файлы: ${items.length}?`,
            ),
      text: t(
        "Files disappear from the library. You can restore them for 30 days. Chats stay.",
        "Файлы исчезнут из библиотеки. Их можно вернуть в течение 30 дней. Чаты останутся.",
      ),
      action: t("Delete", "Удалить"),
      onConfirm: () => {
        const gone = new Set(items.map(({ id }) => id));
        list.change((data) => ({
          ...data,
          items: data.items.filter(({ id }) => !gone.has(id)),
        }));
        void Promise.allSettled(
          items.map(({ id }) => api.deleteLibrary(id)),
        ).then((results) => {
          const failed = results.find(({ status }) => status === "rejected");
          if (failed?.status === "rejected") {
            report(failed.reason);
            void list.reload();
          } else notify(t("Deleted", "Удалено"));
        });
      },
    });
  return (
    <Loaded source={list} rows={6}>
      {({ items }) => (
        <>
          {items.length > 0 && (
            <p className="gx-set-note">
              {t("In total", "Всего")}:{" "}
              {size(items.reduce((sum, item) => sum + item.bytes, 0))}
            </p>
          )}
          <Records
            id="files"
            label={t("Files", "Файлы")}
            items={items}
            keyOf={fileKey}
            nameOf={(item) => item.name}
            text={(item) => `${item.name} ${item.chat ?? ""}`}
            columns={columns}
            filters={filters}
            initial={{ sort: "date", down: true }}
            busy={list.loading}
            exportName="genyxo-files"
            onOpen={view}
            menu={(item) => [
              {
                label: t("Open in the library", "Открыть в библиотеке"),
                icon: "library",
                onSelect: () => view(item),
              },
              {
                label: t("Download", "Скачать"),
                icon: "download",
                onSelect: () =>
                  void api.libraryItem(item.id).then(download).catch(report),
              },
              ...(item.chatId
                ? [
                    {
                      label: t("Open the chat", "Открыть чат"),
                      icon: "chat" as const,
                      onSelect: () => {
                        if (item.chatId) openChat(item.chatId, item.chat ?? "");
                      },
                    },
                  ]
                : []),
              "-",
              {
                label: t("Delete", "Удалить"),
                icon: "trash",
                danger: true,
                onSelect: () => remove([item]),
              },
            ]}
            bulk={[
              {
                label: t("Delete", "Удалить"),
                icon: "trash",
                danger: true,
                run: remove,
              },
            ]}
            empty={t(
              "No files yet. Attachments and results from chats appear here.",
              "Файлов пока нет. Здесь появятся вложения и результаты из чатов.",
            )}
          />
        </>
      )}
    </Loaded>
  );
}

const ratedKey = (item: Rated) => String(item.messageId);
function Ratings() {
  const { t } = usePreferences();
  const { moment } = useDates();
  const { notify, report } = useFeedback();
  const openChat = useOpenChat();
  const list = useRemote(api.ratings);
  const { items } = list.data ?? { items: [] };
  const models = useMemo(
    () => [...new Set(items.map(({ model }) => model))].filter(Boolean).sort(),
    [items],
  );
  const columns = useMemo<readonly Column<Rated>[]>(
    () => [
      {
        id: "answer",
        label: t("Answer", "Ответ"),
        value: (item) => item.text,
        show: (item) => (
          <span className="gx-cell">
            <Icon name={item.rating === "up" ? "like" : "dislike"} />
            <span title={item.text}>{item.text || item.title}</span>
          </span>
        ),
        fixed: true,
      },
      {
        id: "rating",
        label: t("Rating", "Оценка"),
        value: (item) => (item.rating === "up" ? 1 : 0),
        show: (item) =>
          item.rating === "up" ? t("Good", "Хорошо") : t("Bad", "Плохо"),
      },
      {
        id: "chat",
        label: t("Chat", "Чат"),
        value: (item) => item.title,
        width: "minmax(5rem, 0.5fr)",
      },
      { id: "model", label: t("Model", "Модель"), value: (item) => item.model },
      {
        id: "date",
        label: t("Date", "Дата"),
        value: (item) => item.createdAt,
        show: (item) => moment(item.createdAt),
      },
    ],
    [moment, t],
  );
  const filters = useMemo<readonly Filter<Rated>[]>(
    () => [
      {
        id: "rating",
        label: t("Rating", "Оценка"),
        options: [
          {
            id: "up",
            label: t("Good", "Хорошо"),
            match: (item) => item.rating === "up",
          },
          {
            id: "down",
            label: t("Bad", "Плохо"),
            match: (item) => item.rating === "down",
          },
        ],
      },
      ...(models.length > 1
        ? [
            {
              id: "model",
              label: t("Model", "Модель"),
              options: models.map((id) => ({
                id,
                label: id,
                match: (item: Rated) => item.model === id,
              })),
            },
          ]
        : []),
    ],
    [models, t],
  );
  async function rate(picked: readonly Rated[], rating: "up" | "down" | null) {
    const ids = new Set(picked.map(({ messageId }) => messageId));
    list.change((data) => ({
      ...data,
      items: rating
        ? data.items.map((item) =>
            ids.has(item.messageId) ? { ...item, rating } : item,
          )
        : data.items.filter((item) => !ids.has(item.messageId)),
    }));
    try {
      for (const item of picked) {
        const marks = await api.markMessage(item.chatId, item.messageId, {
          rating,
        });
        const key = chats.find(item.chatId);
        if (key) chats.mark(key, () => marks);
      }
      if (!rating)
        notify(t("Rating withdrawn", "Оценка снята"), {
          action: {
            label: t("Undo", "Отменить"),
            run: () => void restore(picked),
          },
        });
    } catch (error) {
      report(error);
      void list.reload();
    }
  }
  async function restore(picked: readonly Rated[]) {
    await Promise.allSettled(
      picked.map((item) =>
        api.markMessage(item.chatId, item.messageId, { rating: item.rating }),
      ),
    );
    await list.reload();
  }
  return (
    <Loaded source={list} rows={6}>
      {() => (
        <Records
          id="ratings"
          label={t("Ratings", "Оценки")}
          items={items}
          keyOf={ratedKey}
          nameOf={(item) => item.text || item.title}
          text={(item) => `${item.text} ${item.title} ${item.model}`}
          columns={columns}
          filters={filters}
          initial={{ sort: "date", down: true, hidden: ["rating"] }}
          busy={list.loading}
          exportName="genyxo-ratings"
          onOpen={(item) => openChat(item.chatId, item.title)}
          menu={(item) => [
            {
              label: t("Open the chat", "Открыть чат"),
              icon: "chat",
              onSelect: () => openChat(item.chatId, item.title),
            },
            {
              label:
                item.rating === "up"
                  ? t("Change to “Bad”", "Сменить на «Плохо»")
                  : t("Change to “Good”", "Сменить на «Хорошо»"),
              icon: item.rating === "up" ? "dislike" : "like",
              onSelect: () =>
                void rate([item], item.rating === "up" ? "down" : "up"),
            },
            "-",
            {
              label: t("Withdraw", "Снять оценку"),
              icon: "trash",
              danger: true,
              onSelect: () => void rate([item], null),
            },
          ]}
          bulk={[
            {
              label: t("Withdraw", "Снять оценку"),
              icon: "trash",
              danger: true,
              run: (picked) => void rate(picked, null),
            },
          ]}
          empty={t(
            "You have not rated answers yet.",
            "Вы ещё не оценивали ответы.",
          )}
        />
      )}
    </Loaded>
  );
}

function Export() {
  const { t, locale } = usePreferences();
  const { notify, report } = useFeedback();
  const [parts, setParts] = useState<ReadonlySet<ExportPart>>(
    new Set(exportParts),
  );
  const [period, setPeriod] = useState<"all" | "30" | "365" | "own">("all");
  const [from, setFrom] = useState(() =>
    dayKey(new Date(Date.now() - 30 * DAY)),
  );
  const [to, setTo] = useState(() => dayKey(new Date()));
  const [format, setFormat] = useState<ExportFormat>("json");
  const [count, setCount] = useState<number | null>(null);
  const work = useRef<AbortController | null>(null);
  const owner = useOwnerCode();
  const names: Readonly<Record<ExportPart, string>> = {
    chats: t("Chats and messages", "Чаты и сообщения"),
    profile: t("Profile and settings", "Профиль и настройки"),
    projects: t("Projects", "Проекты"),
    memory: t("Memory", "Память"),
    skills: t("Skills", "Навыки"),
    tasks: t("Scheduled tasks", "Запланированные задачи"),
    drafts: t("Unsent drafts", "Неотправленные черновики"),
    files: t("File list and texts", "Список файлов и тексты"),
    payments: t("Balance history", "История баланса"),
  };
  const wrong = period === "own" && (!from || !to || from > to);
  async function run() {
    const stop = new AbortController();
    work.current = stop;
    setCount(0);
    try {
      const range =
        period === "all"
          ? {}
          : period === "own"
            ? { from, to }
            : { from: dayKey(new Date(Date.now() - Number(period) * DAY)) };
      const data = await collect(
        exportParts.filter((part) => parts.has(part)),
        range,
        setCount,
        stop.signal,
      );
      const text = render(data, format);
      const blob = new Blob([text], { type: "application/json" });
      if (blob.size > MAX_EXPORT) {
        notify(
          t(
            "There is too much data for one file. Choose a shorter period.",
            "Для одного файла данных слишком много. Выберите период короче.",
          ),
          { tone: "error" },
        );
        return;
      }
      saveFile(blob, `genyxo-${dayKey(new Date())}.${format}`);
      notify(t("The file is ready", "Файл готов"));
    } catch (error) {
      if (!stop.signal.aborted) report(error, () => void run());
    } finally {
      setCount(null);
      work.current = null;
    }
  }
  const periods = t("Period", "Период");
  const formats = t("Format", "Формат");
  return (
    <>
      <Section title={t("What to save", "Что сохранить")}>
        {exportParts.map((part) => (
          <Setting key={part} label={names[part]}>
            <Switch
              label={names[part]}
              checked={parts.has(part)}
              onChange={(on) =>
                setParts((now) => {
                  const next = new Set(now);
                  if (on) next.add(part);
                  else next.delete(part);
                  return next;
                })
              }
            />
          </Setting>
        ))}
      </Section>
      <Section>
        <Setting
          id="export-period"
          label={periods}
          note={t(
            "Applies to messages, files and balance history",
            "Действует на сообщения, файлы и историю баланса",
          )}
        >
          <Segments
            label={periods}
            value={period}
            onChange={setPeriod}
            options={[
              { id: "all", label: t("All time", "Всё время") },
              { id: "365", label: t("Year", "Год") },
              { id: "30", label: t("Month", "Месяц") },
              { id: "own", label: t("Dates", "Даты") },
            ]}
          />
        </Setting>
        {period === "own" && (
          <Setting label={t("From and to", "С какого по какое")}>
            <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
          </Setting>
        )}
        <Setting
          label={formats}
          note={
            format === "json"
              ? t(
                  "For programs and moving to another service",
                  "Для программ и переноса в другой сервис",
                )
              : t("Easy to read and print", "Удобно читать и печатать")
          }
        >
          <Segments
            label={formats}
            value={format}
            onChange={setFormat}
            options={[
              { id: "json", label: "JSON" },
              { id: "md", label: t("Text", "Текст") },
            ]}
          />
        </Setting>
      </Section>
      <div className="gx-set-actions">
        {count === null ? (
          <Button
            tone="primary"
            icon="download"
            busy={owner.busy}
            disabled={!parts.size || wrong}
            onClick={() => owner.ask(() => void run())}
          >
            {t("Save to a file", "Сохранить в файл")}
          </Button>
        ) : (
          <>
            <Spinner />
            <span role="status">
              {t("Records collected", "Собрано записей")}:{" "}
              {count.toLocaleString(locale)}
            </span>
            <Button onClick={() => work.current?.abort()}>
              {t("Stop", "Остановить")}
            </Button>
          </>
        )}
      </div>
      {owner.dialog}
    </>
  );
}

export function DateRange({
  from,
  to,
  onFrom,
  onTo,
}: {
  from: string;
  to: string;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
}) {
  const { t } = usePreferences();
  const today = dayKey(new Date());
  return (
    <span className="gx-range">
      <input
        className="gx-input"
        type="date"
        max={to || today}
        value={from}
        aria-label={t("From", "С")}
        onChange={(event) => onFrom(event.target.value)}
      />
      <span aria-hidden="true">–</span>
      <input
        className="gx-input"
        type="date"
        min={from}
        max={today}
        value={to}
        aria-label={t("To", "По")}
        onChange={(event) => onTo(event.target.value)}
      />
    </span>
  );
}

function DeleteAccount() {
  const { t, locale } = usePreferences();
  const { profile, credits } = useWorkspace();
  const { report, notify } = useFeedback();
  const { open } = usePlace();
  const state = useRemote(loadDeletion);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const owner = useOwnerCode();
  const act = async (action: "request" | "cancel", email?: string) => {
    setBusy(true);
    try {
      const next = await api.deletion(action, email);
      state.change(() => next);
      if (action === "cancel")
        notify(t("Your account stays", "Аккаунт остаётся"));
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Loaded source={state} rows={3}>
      {(data) =>
        data.pending && data.dueAt ? (
          <Section>
            <Setting
              label={t(
                `The account will be deleted on ${new Date(data.dueAt).toLocaleDateString(locale, { day: "numeric", month: "long" })}`,
                `Аккаунт удалится ${new Date(data.dueAt).toLocaleDateString(locale, { day: "numeric", month: "long" })}`,
              )}
              note={t(
                "Until then everything works as usual",
                "До этого дня всё работает как обычно",
              )}
            >
              <Button
                tone="primary"
                busy={busy}
                onClick={() => void act("cancel")}
              >
                {t("Keep the account", "Оставить аккаунт")}
              </Button>
            </Setting>
          </Section>
        ) : (
          <>
            <Section>
              <Setting
                label={t("What will be deleted", "Что удалится")}
                note={t(
                  "Chats, files, projects, memory, skills, tasks, settings, shared links and connected plugins",
                  "Чаты, файлы, проекты, память, навыки, задачи, настройки, общие ссылки и подключённые плагины",
                )}
              />
              <Setting
                label={t("What will stay", "Что останется")}
                note={t(
                  "Purchase invoices with your name and billing details, without the email, for as long as tax law requires",
                  "Счета за покупки с именем и платёжными данными, без почты. Хранятся, сколько требует налоговый закон",
                )}
              />
              {credits !== null && credits >= 1 && (
                <Setting
                  label={t(
                    `Unused credits: ${Math.floor(credits)}`,
                    `Неиспользованные кредиты: ${Math.floor(credits)}`,
                  )}
                  note={t(
                    "They will disappear with the account",
                    "Исчезнут вместе с аккаунтом",
                  )}
                />
              )}
              <Setting
                label={t(
                  `Time to change your mind: ${data.days} days`,
                  `Время передумать: ${data.days} дней`,
                )}
                note={t(
                  "Sign in and cancel the deletion here or on the site",
                  "Войдите и отмените удаление здесь или на сайте",
                )}
              />
            </Section>
            <div className="gx-set-actions">
              <Button icon="download" onClick={() => open("export")}>
                {t("Save my data first", "Сначала сохранить данные")}
              </Button>
              <Button
                tone="danger"
                busy={busy || owner.busy}
                disabled={!profile}
                onClick={() => setAsking(true)}
              >
                {t("Delete the account", "Удалить аккаунт")}
              </Button>
            </div>
            {asking && (
              <TextDialog
                title={t("Delete the account?", "Удалить аккаунт?")}
                label={t(
                  "Enter the email of the account",
                  "Введите почту аккаунта",
                )}
                placeholder={t(
                  "Enter the email of the account",
                  "Введите почту аккаунта",
                )}
                maxLength={254}
                action={t("Delete", "Удалить")}
                check={(value) =>
                  value.toLowerCase() === profile?.email?.toLowerCase()
                    ? null
                    : t(
                        "This is not the email of this account.",
                        "Это не почта этого аккаунта.",
                      )
                }
                onSave={(value) => {
                  setAsking(false);
                  owner.ask(() => void act("request", value));
                }}
                onClose={() => setAsking(false)}
              />
            )}
            {owner.dialog}
          </>
        )
      }
    </Loaded>
  );
}
const loadDeletion = () => api.deletion("status");

function AboutData() {
  const { t } = usePreferences();
  const facts = [
    [
      t("In your account", "В вашем аккаунте"),
      t(
        "Chats, unsent drafts, files, projects, memory and settings. They are the same here and on the site. Drafts are deleted after 14 days.",
        "Чаты, неотправленные черновики, файлы, проекты, память и настройки. Они одни и те же здесь и на сайте. Черновики удаляются через 14 дней.",
      ),
    ],
    [
      t("Only on this computer", "Только на этом компьютере"),
      t(
        "Code folders, folder notes, time balance and the look of the app. Files of a folder leave the computer only when the agent reads them for your task.",
        "Папки кода, заметки папок, баланс времени и вид приложения. Файлы папки покидают компьютер, только когда агент читает их для вашей задачи.",
      ),
    ],
    [
      t("What AI models receive", "Что получают модели ИИ"),
      t(
        "Your message, attachments, the needed part of the chat and memory. Without them there is no answer.",
        "Ваше сообщение, вложения, нужную часть чата и память. Без этого ответа не будет.",
      ),
    ],
    [
      t("Voice", "Голос"),
      t(
        "A recording is sent only to turn it into text and is not saved in the account.",
        "Запись отправляется только для перевода в текст и в аккаунте не сохраняется.",
      ),
    ],
  ];
  return (
    <>
      <Section>
        {facts.map(([label, note]) => (
          <Setting key={label} label={label} note={note} tall />
        ))}
      </Section>
      <div className="gx-set-actions">
        <Button
          icon="external"
          onClick={() =>
            openExternal("https://genyxo.com/policies/privacy-policy")
          }
        >
          {t("Privacy policy", "Политика конфиденциальности")}
        </Button>
      </div>
    </>
  );
}

const pages: Readonly<Record<string, () => ReactNode>> = {
  shared: SharedChats,
  files: Files,
  ratings: Ratings,
  deleted: Deleted,
  export: Export,
  "delete-account": DeleteAccount,
  "about-data": AboutData,
};
export function DataSettings() {
  const { t } = usePreferences();
  const { report } = useFeedback();
  const { settings } = useInteractions();
  const { sub } = usePlace();
  const Inner = sub ? pages[sub] : undefined;
  if (Inner) return <Inner />;
  return (
    <>
      <Section>
        <SubLink
          id="shared"
          to="shared"
          label={t("Shared chats", "Общие чаты")}
          note={t(
            "Links that others can open",
            "Ссылки, которые могут открыть другие",
          )}
        />
        <SubLink
          id="files"
          to="files"
          label={t("Files", "Файлы")}
          note={t(
            "Everything uploaded and created in chats",
            "Всё, что загружено и создано в чатах",
          )}
        />
        <SubLink
          id="ratings"
          to="ratings"
          label={t("Ratings", "Оценки")}
          note={t(
            "Answers you marked as good or bad",
            "Ответы, которые вы отметили как хорошие или плохие",
          )}
        />
        <SubLink
          id="deleted"
          to="deleted"
          label={t("Recently deleted", "Недавно удалённые")}
          note={t(
            "Chats, projects and files from the last 30 days",
            "Чаты, проекты и файлы за последние 30 дней",
          )}
        />
      </Section>
      <Section>
        <Setting
          id="handoff"
          label={t(
            "Continue on another device",
            "Продолжать на другом устройстве",
          )}
          note={t(
            "The open chat and unsent drafts with files appear where you signed in",
            "Открытый чат и неотправленные черновики с файлами появятся там, где вы вошли",
          )}
        >
          <Switch
            label={t(
              "Continue on another device",
              "Продолжать на другом устройстве",
            )}
            checked={settings.handoff}
            onChange={(on) => {
              if (!on) void handoff.forget().catch(report);
              updateInteractions({ handoff: on });
            }}
          />
        </Setting>
      </Section>
      <Section>
        <SubLink
          id="export"
          to="export"
          label={t("Save my data", "Сохранить мои данные")}
          note={t(
            "One file with chats, projects and settings",
            "Один файл с чатами, проектами и настройками",
          )}
          action={t("Choose", "Выбрать")}
        />
        <SubLink
          id="about-data"
          to="about-data"
          label={t("Where data is kept", "Где хранятся данные")}
          action={t("Read", "Прочитать")}
        />
      </Section>
      <Section>
        <SubLink
          id="delete-account"
          to="delete-account"
          label={t("Delete the account", "Удалить аккаунт")}
          note={t(
            "With 14 days to change your mind",
            "Есть 14 дней, чтобы передумать",
          )}
          action={t("Open", "Открыть")}
        />
      </Section>
    </>
  );
}
