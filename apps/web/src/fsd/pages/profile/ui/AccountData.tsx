"use client";
import { useRef, useState, useSyncExternalStore } from "react";
import {
  getInteractions,
  getServerInteractions,
  subscribeInteractions,
  updateInteractions,
} from "@/shared/lib/interaction-settings";
import { sizeText } from "@/shared/lib/record-view";
import { copyText } from "@/shared/lib/clipboard";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { Spinner } from "@/shared/ui/Spinner";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import {
  accountRequest,
  useAccountResource,
  type Account,
} from "../model/account";
import {
  openChat,
  runAll,
  send,
  type AccountFile,
  type Deletion,
  type Items,
  type RatedAnswer,
  type SharedChat,
} from "../model/account-data";
import {
  collectExport,
  EXPORT_PARTS,
  renderExport,
  type ExportPart,
} from "../model/export-data";
import { dayKey, fill, saveFile } from "../model/files";
import { TextDialog, useFeedback } from "./AccountFeedback";
import { Action, Row, Section, State, useAccountText } from "./account-ui";
import {
  Cell,
  DateRange,
  LinkRow,
  Toggle,
  useAgeFilter,
  useMoments,
} from "./list-parts";
import { RecordList } from "./RecordList";
import { useOwnerCode } from "./use-owner-code";
import page from "./ProfilePage.module.css";
import styles from "./RecordList.module.css";

const DAY = 86_400_000;

export function SharedChats() {
  const { text } = useAccountText();
  const { moment } = useMoments();
  const { notify, report } = useFeedback();
  const list = useAccountResource<Items<SharedChat>>("profile/data/shares");
  const age = useAgeFilter<SharedChat>((item) => item.sharedAt);
  const nameOf = (item: SharedChat) =>
    item.title || text("untitled_chat", "Untitled chat");
  const fresh = text("share_fresh", "Up to date");
  const stale = text("share_stale", "There are new messages");
  const share = (item: SharedChat, method: string) =>
    send(`chat/workspace/conversations/${item.conversationId}/share`, method);
  const copy = (items: readonly SharedChat[]) =>
    void copyText(items.map(({ url }) => url).join("\n")).then(
      () => notify(text("link_copied", "Link copied")),
      report,
    );
  const publish = (items: readonly SharedChat[], message: string) =>
    void runAll(items, (item) => share(item, "POST"))
      .then(() => notify(message), report)
      .finally(list.reload);
  function revoke(items: readonly SharedChat[]) {
    const gone = new Set(items.map(({ conversationId }) => conversationId));
    list.change((data) => ({
      items: data.items.filter((item) => !gone.has(item.conversationId)),
    }));
    void runAll(items, (item) => share(item, "DELETE")).then(
      () =>
        notify(text("share_closed", "The links no longer open"), {
          label: text("share_again", "Share again"),
          run: () => publish(items, text("share_opened", "The links work")),
        }),
      (error) => {
        report(error);
        list.reload();
      },
    );
  }
  return (
    <State loading={list.loading} error={list.error} retry={list.refresh}>
      {list.data && (
        <RecordList
          id="shared"
          label={text("shared_chats", "Shared chats")}
          items={list.data.items}
          keyOf={(item) => String(item.conversationId)}
          nameOf={nameOf}
          columns={[
            {
              id: "name",
              label: text("list_chat", "Chat"),
              value: nameOf,
              fixed: true,
            },
            {
              id: "date",
              label: text("share_date", "Shared"),
              value: (item) => item.sharedAt,
              show: (item) => moment(item.sharedAt),
            },
            {
              id: "state",
              label: text("list_state", "State"),
              value: (item) => (item.upToDate ? fresh : stale),
            },
          ]}
          filters={[
            {
              id: "state",
              label: text("list_state", "State"),
              options: [
                { id: "fresh", label: fresh, match: (item) => item.upToDate },
                { id: "old", label: stale, match: (item) => !item.upToDate },
              ],
            },
            age,
          ]}
          initial={{ sort: "date", down: true }}
          exportName="genyxo-shared"
          onOpen={(item) => void openChat(item.conversationId).catch(report)}
          menu={(item) => [
            {
              label: text("open_chat", "Open the chat"),
              icon: "chat",
              run: () => void openChat(item.conversationId).catch(report),
            },
            {
              label: text("share_page", "Open the shared page"),
              icon: "external",
              run: () => window.open(item.url, "_blank", "noopener"),
            },
            {
              label: text("copy_link", "Copy link"),
              icon: "link",
              run: () => copy([item]),
            },
            ...(item.upToDate
              ? []
              : [
                  {
                    label: text("share_update", "Show new messages"),
                    icon: "restore",
                    run: () =>
                      publish(
                        [item],
                        text("share_updated", "New messages are now visible"),
                      ),
                  },
                ]),
            {
              label: text("share_close", "Close the link"),
              icon: "trash",
              danger: true,
              run: () => revoke([item]),
            },
          ]}
          bulk={[
            {
              label: text("copy_link", "Copy link"),
              icon: "link",
              run: copy,
            },
            {
              label: text("share_close", "Close the link"),
              icon: "trash",
              danger: true,
              run: revoke,
            },
          ]}
          empty={
            <p>
              {text(
                "shared_empty",
                "You have no shared chats. Use Share in a chat to make a link.",
              )}
            </p>
          }
        />
      )}
    </State>
  );
}

const fileKind = (item: AccountFile) =>
  /image|video/.test(item.type) ||
  /\.(png|jpe?g|webp|gif|svg|mp4)$/i.test(item.name)
    ? "image"
    : /code/.test(item.type)
      ? "code"
      : "document";

async function downloadFile(item: AccountFile) {
  const full = await accountRequest<{
    name: string;
    content?: string | null;
    url?: string | null;
  }>(`chat/workspace/library/${item.id}`);
  const source = full.content || full.url || "";
  const token = localStorage.getItem("authToken") ?? "";
  const own = source.startsWith("/api/");
  const local = own || source.startsWith("data:");
  if (!local && /^https:\/\//.test(source)) {
    window.open(source, "_blank", "noopener");
    return;
  }
  const blob = local
    ? await fetch(
        source,
        own ? { headers: { Authorization: `Bearer ${token}` } } : {},
      ).then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.blob();
      })
    : new Blob([source], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = full.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function AccountFiles() {
  const { text, lang } = useAccountText();
  const { moment } = useMoments();
  const { notify, report, confirm } = useFeedback();
  const list = useAccountResource<Items<AccountFile>>("profile/data/files");
  const age = useAgeFilter<AccountFile>((item) => item.createdAt);
  const kinds = {
    image: text("files_images", "Pictures and video"),
    document: text("files_documents", "Documents"),
    code: text("files_code", "Code"),
  } as const;
  const open = (item: AccountFile) =>
    location.assign(`/library?tab=all&q=${encodeURIComponent(item.name)}`);
  const remove = (items: readonly AccountFile[]) =>
    confirm({
      title: text("files_delete_question", "Delete files?"),
      body: fill(
        text(
          "files_delete_help",
          "Files: {count}. They disappear from the library and cannot be restored. Chats stay.",
        ),
        { count: items.length },
      ),
      action: text("delete", "Delete"),
      onConfirm: () => {
        const gone = new Set(items.map(({ id }) => id));
        list.change((data) => ({
          items: data.items.filter(({ id }) => !gone.has(id)),
        }));
        void runAll(items, ({ id }) =>
          send(`chat/workspace/library/${id}`, "DELETE"),
        ).then(
          () => notify(text("deleted", "Deleted")),
          (error) => {
            report(error);
            list.reload();
          },
        );
      },
    });
  return (
    <State loading={list.loading} error={list.error} retry={list.refresh}>
      {list.data && (
        <div className={styles.stack}>
          {list.data.items.length > 0 && (
            <p className={styles.note}>
              {text("files_total", "In total")}:{" "}
              {sizeText(
                list.data.items.reduce((sum, item) => sum + item.bytes, 0),
                lang,
              )}
            </p>
          )}
          <RecordList
            id="files"
            label={text("files", "Files")}
            items={list.data.items}
            keyOf={(item) => String(item.id)}
            nameOf={(item) => item.name}
            textOf={(item) => `${item.name} ${item.conversation ?? ""}`}
            columns={[
              {
                id: "name",
                label: text("list_file", "File"),
                value: (item) => item.name,
                show: (item) => {
                  const kind = fileKind(item);
                  return (
                    <Cell icon={kind === "image" ? "image" : "file"}>
                      {item.name}
                    </Cell>
                  );
                },
                fixed: true,
              },
              {
                id: "chat",
                label: text("list_chat", "Chat"),
                value: (item) => item.conversation ?? "",
                show: (item) => item.conversation || "—",
                width: "minmax(5rem, 0.5fr)",
              },
              {
                id: "size",
                label: text("list_size", "Size"),
                value: (item) => item.bytes,
                show: (item) => sizeText(item.bytes, lang),
                end: true,
              },
              {
                id: "date",
                label: text("list_added", "Added"),
                value: (item) => item.createdAt,
                show: (item) => moment(item.createdAt),
              },
            ]}
            filters={[
              {
                id: "type",
                label: text("list_type", "Type"),
                options: (["image", "document", "code"] as const).map(
                  (kind) => ({
                    id: kind,
                    label: kinds[kind],
                    match: (item: AccountFile) => fileKind(item) === kind,
                  }),
                ),
              },
              {
                id: "size",
                label: text("list_size", "Size"),
                options: [
                  {
                    id: "small",
                    label: text("size_small", "Up to 100 KB"),
                    match: (item) => item.bytes < 102_400,
                  },
                  {
                    id: "middle",
                    label: text("size_middle", "100 KB to 1 MB"),
                    match: (item) =>
                      item.bytes >= 102_400 && item.bytes < 1_048_576,
                  },
                  {
                    id: "large",
                    label: text("size_large", "Over 1 MB"),
                    match: (item) => item.bytes >= 1_048_576,
                  },
                ],
              },
              age,
            ]}
            initial={{ sort: "date", down: true }}
            exportName="genyxo-files"
            onOpen={open}
            menu={(item) => [
              {
                label: text("open_library", "Open in the library"),
                icon: "library",
                run: () => open(item),
              },
              {
                label: text("download", "Download"),
                icon: "download",
                run: () => void downloadFile(item).catch(report),
              },
              ...(item.conversationId
                ? [
                    {
                      label: text("open_chat", "Open the chat"),
                      icon: "chat",
                      run: () =>
                        void openChat(Number(item.conversationId)).catch(
                          report,
                        ),
                    },
                  ]
                : []),
              {
                label: text("delete", "Delete"),
                icon: "trash",
                danger: true,
                run: () => remove([item]),
              },
            ]}
            bulk={[
              {
                label: text("delete", "Delete"),
                icon: "trash",
                danger: true,
                run: remove,
              },
            ]}
            empty={
              <p>
                {text(
                  "files_empty",
                  "No files yet. Attachments and results from chats appear here.",
                )}
              </p>
            }
          />
        </div>
      )}
    </State>
  );
}

export function AnswerRatings() {
  const { text } = useAccountText();
  const { moment } = useMoments();
  const { notify, report } = useFeedback();
  const list = useAccountResource<Items<RatedAnswer>>("profile/data/ratings");
  const good = text("rating_good", "Good");
  const bad = text("rating_bad", "Bad");
  const label = text("rating", "Rating");
  const models = [
    ...new Set((list.data?.items ?? []).map(({ model }) => model ?? "")),
  ]
    .filter(Boolean)
    .sort();
  const put = (item: RatedAnswer, rating: RatedAnswer["rating"] | null) =>
    send("profile/data/ratings", "POST", {
      conversationId: item.conversationId,
      messageId: item.messageId,
      rating,
    });
  function rate(
    items: readonly RatedAnswer[],
    rating: RatedAnswer["rating"] | null,
  ) {
    const ids = new Set(items.map(({ messageId }) => messageId));
    list.change((data) => ({
      items: rating
        ? data.items.map((item) =>
            ids.has(item.messageId) ? { ...item, rating } : item,
          )
        : data.items.filter((item) => !ids.has(item.messageId)),
    }));
    void runAll(items, (item) => put(item, rating)).then(
      () =>
        rating
          ? undefined
          : notify(text("rating_withdrawn", "Rating withdrawn"), {
              label: text("undo", "Undo"),
              run: () =>
                void runAll(items, (item) => put(item, item.rating))
                  .catch(report)
                  .finally(list.reload),
            }),
      (error) => {
        report(error);
        list.reload();
      },
    );
  }
  return (
    <State loading={list.loading} error={list.error} retry={list.refresh}>
      {list.data && (
        <RecordList
          id="ratings"
          label={text("ratings", "Ratings")}
          items={list.data.items}
          keyOf={(item) => String(item.messageId)}
          nameOf={(item) => item.text || item.title}
          textOf={(item) => `${item.text} ${item.title} ${item.model ?? ""}`}
          columns={[
            {
              id: "answer",
              label: text("list_answer", "Answer"),
              value: (item) => item.text || item.title,
              show: (item) => (
                <span title={item.text}>{item.text || item.title}</span>
              ),
              fixed: true,
            },
            {
              id: "rating",
              label,
              value: (item) => (item.rating === "up" ? good : bad),
            },
            {
              id: "chat",
              label: text("list_chat", "Chat"),
              value: (item) => item.title,
              width: "minmax(5rem, 0.5fr)",
            },
            {
              id: "model",
              label: text("list_model", "Model"),
              value: (item) => item.model ?? "",
            },
            {
              id: "date",
              label: text("list_date", "Date"),
              value: (item) => item.createdAt,
              show: (item) => moment(item.createdAt),
            },
          ]}
          filters={[
            {
              id: "rating",
              label,
              options: [
                {
                  id: "up",
                  label: good,
                  match: (item) => item.rating === "up",
                },
                {
                  id: "down",
                  label: bad,
                  match: (item) => item.rating === "down",
                },
              ],
            },
            ...(models.length > 1
              ? [
                  {
                    id: "model",
                    label: text("list_model", "Model"),
                    options: models.map((id) => ({
                      id,
                      label: id,
                      match: (item: RatedAnswer) => item.model === id,
                    })),
                  },
                ]
              : []),
          ]}
          initial={{ sort: "date", down: true, hidden: ["model"] }}
          exportName="genyxo-ratings"
          onOpen={(item) => void openChat(item.conversationId).catch(report)}
          menu={(item) => [
            {
              label: text("open_chat", "Open the chat"),
              icon: "chat",
              run: () => void openChat(item.conversationId).catch(report),
            },
            {
              label:
                item.rating === "up"
                  ? text("rate_bad", "Mark as bad")
                  : text("rate_good", "Mark as good"),
              icon: "edit",
              run: () => rate([item], item.rating === "up" ? "down" : "up"),
            },
            {
              label: text("rate_clear", "Withdraw the rating"),
              icon: "trash",
              danger: true,
              run: () => rate([item], null),
            },
          ]}
          bulk={[
            {
              label: text("rate_clear", "Withdraw the rating"),
              icon: "trash",
              danger: true,
              run: (items) => rate(items, null),
            },
          ]}
          empty={
            <p>
              {text(
                "ratings_empty",
                "No ratings yet. Answers you rate in Genyxo Desktop appear here.",
              )}
            </p>
          }
        />
      )}
    </State>
  );
}

export function DataExport() {
  const { text, lang } = useAccountText();
  const { notify, report } = useFeedback();
  const [parts, setParts] = useState<ReadonlySet<ExportPart>>(
    () => new Set(EXPORT_PARTS),
  );
  const [period, setPeriod] = useState("all");
  const [own, setOwn] = useState(() => ({
    from: dayKey(new Date(Date.now() - 30 * DAY)),
    to: dayKey(new Date()),
  }));
  const [format, setFormat] = useState<"json" | "md">("json");
  const [count, setCount] = useState<number | null>(null);
  const work = useRef<AbortController | null>(null);
  const owner = useOwnerCode();
  const names: Readonly<Record<ExportPart, string>> = {
    chats: text("export_chats", "Chats and messages"),
    profile: text("export_profile", "Profile and settings"),
    projects: text("export_projects", "Projects"),
    memory: text("export_memory", "Memory"),
    skills: text("export_skills", "Skills"),
    tasks: text("export_tasks", "Scheduled tasks"),
    drafts: text("export_drafts", "Unsent drafts"),
    files: text("export_files", "File list and texts"),
    payments: text("export_payments", "Balance history"),
  };
  async function run() {
    const stop = new AbortController();
    work.current = stop;
    setCount(0);
    try {
      const range =
        period === "all"
          ? {}
          : period === "own"
            ? own
            : { from: dayKey(new Date(Date.now() - Number(period) * DAY)) };
      const data = await collectExport(
        EXPORT_PARTS.filter((part) => parts.has(part)),
        range,
        setCount,
        stop.signal,
      );
      saveFile(
        renderExport(data, format),
        `genyxo-${dayKey(new Date())}.${format}`,
        format === "json" ? "application/json" : "text/markdown;charset=utf-8",
      );
      notify(text("export_ready", "The file is ready"));
    } catch (error) {
      if (!stop.signal.aborted) report(error);
    } finally {
      setCount(null);
      work.current = null;
    }
  }
  const periodLabel = text("period", "Period");
  const formatLabel = text("export_format", "Format");
  return (
    <>
      <Section title={text("export_what", "What to save")}>
        <div className={page.group}>
          {EXPORT_PARTS.map((part) => (
            <Row key={part} title={names[part]}>
              <Toggle
                label={names[part]}
                checked={parts.has(part)}
                onChange={(on) =>
                  setParts(
                    new Set(
                      EXPORT_PARTS.filter((item) =>
                        item === part ? on : parts.has(item),
                      ),
                    ),
                  )
                }
              />
            </Row>
          ))}
        </div>
      </Section>
      <Section title={periodLabel}>
        <div className={page.group}>
          <Row
            title={periodLabel}
            description={text(
              "export_period_help",
              "Applies to messages, files and balance history.",
            )}
          >
            <SegmentedControl
              label={periodLabel}
              value={period}
              onChange={setPeriod}
              options={[
                { value: "all", label: text("period_all", "All time") },
                { value: "365", label: text("period_year", "Year") },
                { value: "30", label: text("period_month", "Month") },
                { value: "own", label: text("period_dates", "Dates") },
              ]}
            />
          </Row>
          {period === "own" && (
            <Row title={text("period_dates", "Dates")}>
              <DateRange
                from={own.from}
                to={own.to}
                onChange={(from, to) => setOwn({ from, to })}
              />
            </Row>
          )}
          <Row
            title={formatLabel}
            description={
              format === "json"
                ? text(
                    "export_json_help",
                    "For programs and moving to another service.",
                  )
                : text("export_text_help", "Easy to read and print.")
            }
          >
            <SegmentedControl
              label={formatLabel}
              value={format}
              onChange={(value) => setFormat(value === "md" ? "md" : "json")}
              options={[
                { value: "json", label: "JSON" },
                { value: "md", label: text("export_text", "Text") },
              ]}
            />
          </Row>
        </div>
      </Section>
      <div className={styles.buttons}>
        {count === null ? (
          <Action
            primary
            disabled={!parts.size || (period === "own" && own.from > own.to)}
            busy={owner.busy}
            onClick={() => owner.ask(() => void run())}
          >
            <WorkspaceIcon name="download" size={16} />
            {text("export_save", "Save to a file")}
          </Action>
        ) : (
          <>
            <Spinner size="xs" />
            <span role="status" className={styles.note}>
              {text("export_count", "Records collected")}:{" "}
              {count.toLocaleString(lang)}
            </span>
            <Action onClick={() => work.current?.abort()}>
              {text("stop", "Stop")}
            </Action>
          </>
        )}
      </div>
      {owner.dialog}
    </>
  );
}

export function DeleteAccount({
  account,
  open,
}: {
  account: Account;
  open: (view: string) => void;
}) {
  const { text, lang } = useAccountText();
  const { notify, report } = useFeedback();
  const state = useAccountResource<Deletion>("profile/data/deletion");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const owner = useOwnerCode();
  async function act(path: string, body?: object) {
    setBusy(true);
    try {
      const next = await send<Deletion>(path, "POST", body);
      state.change(() => next);
      if (!next.pending)
        notify(text("deletion_cancelled", "Your account stays"));
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }
  const ask = text("deletion_email", "Enter the email of the account");
  const credits = Math.floor(Number(account.credits));
  return (
    <State loading={state.loading} error={state.error} retry={state.refresh}>
      {state.data &&
        (state.data.pending && state.data.dueAt ? (
          <div className={page.group}>
            <Row
              title={fill(
                text("deletion_date", "The account will be deleted on {date}"),
                {
                  date: new Date(state.data.dueAt).toLocaleDateString(lang, {
                    day: "numeric",
                    month: "long",
                  }),
                },
              )}
              description={text(
                "deletion_until",
                "Until then everything works as usual.",
              )}
            >
              <Action
                primary
                busy={busy}
                onClick={() => void act("profile/data/deletion/cancel")}
              >
                {text("deletion_keep", "Keep the account")}
              </Action>
            </Row>
          </div>
        ) : (
          <div className={styles.stack}>
            <div className={page.group}>
              <Row
                title={text("deletion_gone", "What will be deleted")}
                description={text(
                  "deletion_gone_help",
                  "Chats, files, projects, memory, skills, tasks, settings, shared links and connected plugins.",
                )}
              />
              <Row
                title={text("deletion_stays", "What will stay")}
                description={text(
                  "deletion_stays_help",
                  "Purchase invoices with your name and billing details, without the email, for as long as tax law requires.",
                )}
              />
              {credits >= 1 && (
                <Row
                  title={`${text("deletion_credits", "Unused credits")}: ${credits}`}
                  description={text(
                    "deletion_credits_help",
                    "They will disappear with the account.",
                  )}
                />
              )}
              <Row
                title={fill(
                  text(
                    "deletion_days",
                    "Time to change your mind: {days} days",
                  ),
                  { days: state.data.days },
                )}
                description={text(
                  "deletion_days_help",
                  "Sign in and cancel the deletion here or in the app.",
                )}
              />
            </div>
            <div className={styles.buttons}>
              <Action onClick={() => open("export")}>
                <WorkspaceIcon name="download" size={16} />
                {text("deletion_export", "Save my data first")}
              </Action>
              <Action
                danger
                busy={busy || owner.busy}
                onClick={() => setAsking(true)}
              >
                {text("delete_account", "Delete the account")}
              </Action>
            </div>
            {asking && (
              <TextDialog
                title={text("deletion_question", "Delete the account?")}
                label={ask}
                maxLength={254}
                action={text("delete", "Delete")}
                check={(value) =>
                  value.toLowerCase() === account.email.toLowerCase()
                    ? null
                    : text(
                        "deletion_wrong_email",
                        "This is not the email of this account.",
                      )
                }
                onSave={(email) =>
                  owner.ask(() => void act("profile/data/deletion", { email }))
                }
                onClose={() => setAsking(false)}
              />
            )}
            {owner.dialog}
          </div>
        ))}
    </State>
  );
}

export function AboutData() {
  const { text } = useAccountText();
  return (
    <div className={styles.stack}>
      <div className={page.group}>
        <Row
          title={text("about_account", "In your account")}
          description={text(
            "about_account_help",
            "Chats, unsent drafts, files, projects, memory and settings. They are the same here and in the app. Drafts are deleted after 14 days.",
          )}
        />
        <Row
          title={text("about_browser", "Only in this browser")}
          description={text(
            "about_browser_help",
            "Colors, fonts, saved themes, time balance and the look of lists.",
          )}
        />
        <Row
          title={text("about_models", "What AI models receive")}
          description={text(
            "about_models_help",
            "Your message, attachments, the needed part of the chat and memory. Without them there is no answer.",
          )}
        />
        <Row
          title={text("about_voice", "Voice")}
          description={text(
            "about_voice_help",
            "A recording is sent only to turn it into text and is not saved in the account.",
          )}
        />
      </div>
      <div className={styles.buttons}>
        <a className={page.button} href="/policies/privacy-policy">
          {text("privacy_policy", "Privacy policy")}
          <WorkspaceIcon name="arrow-right" size={15} />
        </a>
      </div>
    </div>
  );
}

export function AccountData({ open }: { open: (view: string) => void }) {
  const { text } = useAccountText();
  const { report } = useFeedback();
  const { settings } = useSyncExternalStore(
    subscribeInteractions,
    getInteractions,
    getServerInteractions,
  );
  return (
    <div className={styles.stack}>
      <div className={page.group}>
        <LinkRow
          title={text("shared_chats", "Shared chats")}
          description={text("shared_chats_help", "Links that others can open.")}
          onClick={() => open("shared")}
        />
        <LinkRow
          title={text("files", "Files")}
          description={text(
            "files_help",
            "Everything uploaded and created in chats.",
          )}
          onClick={() => open("files")}
        />
        <LinkRow
          title={text("ratings", "Ratings")}
          description={text(
            "ratings_help",
            "Answers you marked as good or bad.",
          )}
          onClick={() => open("ratings")}
        />
      </div>
      <div className={page.group}>
        <Row
          title={text("handoff", "Continue on another device")}
          description={text(
            "handoff_help",
            "The open chat and unsent drafts with files appear where you signed in.",
          )}
        >
          <Toggle
            label={text("handoff", "Continue on another device")}
            checked={settings.handoff}
            onChange={(on) => {
              if (!on) void send("chat/handoff", "DELETE").catch(report);
              void updateInteractions({ handoff: on });
            }}
          />
        </Row>
      </div>
      <div className={page.group}>
        <LinkRow
          title={text("export_data", "Save my data")}
          description={text(
            "export_data_help",
            "One file with chats, projects and settings.",
          )}
          action={text("choose", "Choose")}
          onClick={() => open("export")}
        />
        <LinkRow
          title={text("about_data", "Where data is kept")}
          action={text("read", "Read")}
          onClick={() => open("about")}
        />
      </div>
      <div className={page.group}>
        <LinkRow
          title={text("delete_account", "Delete the account")}
          description={text(
            "delete_account_help",
            "With 14 days to change your mind.",
          )}
          action={text("open", "Open")}
          onClick={() => open("delete")}
        />
      </div>
    </div>
  );
}
