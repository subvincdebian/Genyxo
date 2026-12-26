"use client";
import { DeviceIcon, deviceDetails } from "@/shared/ui/DeviceIcon";
import { accountRequest } from "../model/account";
import { runAll, send } from "../model/account-data";
import { fill } from "../model/files";
import { useFeed } from "../model/use-feed";
import { useFeedback } from "./AccountFeedback";
import { Action, State, useAccountText } from "./account-ui";
import { Cell, useAgeFilter, useMoments } from "./list-parts";
import { RecordList } from "./RecordList";
import styles from "./RecordList.module.css";

type SignIn = Readonly<{
  id: string | number;
  userAgent?: string;
  ip?: string;
  createdAt: string;
}>;
type Chat = Readonly<{
  id: number;
  title?: string;
  publicId?: string;
  createdAt: string;
}>;
const SIZE = 50;
const loadHistory = async (cursor: string) => {
  const data = await accountRequest<{
    items: SignIn[];
    nextCursor?: string | null;
  }>(
    `profile/security-history${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
  );
  return { items: data.items, next: data.nextCursor || null };
};
const loadArchive = async (cursor: string) => {
  const offset = Number(cursor || 0);
  const data = await accountRequest<{ items: Chat[]; hasMore?: boolean }>(
    `chat/workspace/conversations?archived=true&limit=${SIZE}&offset=${offset}`,
  );
  return {
    items: data.items,
    next: data.hasMore ? String(offset + data.items.length) : null,
  };
};

function More({
  feed,
}: {
  feed: {
    next: string | null;
    loading: boolean;
    error: Error | null;
    more: () => void;
  };
}) {
  const { text } = useAccountText();
  if (!feed.next) return null;
  return (
    <Action busy={feed.loading} onClick={feed.more}>
      {feed.error
        ? text("try_again", "Try again")
        : text("load_older", "Load older")}
    </Action>
  );
}

export function SignInHistory() {
  const { text } = useAccountText();
  const { moment } = useMoments();
  const feed = useFeed<SignIn>(loadHistory);
  const age = useAgeFilter<SignIn>((item) => item.createdAt);
  const deviceOf = (item: SignIn) => deviceDetails(item.userAgent || "").name;
  const devices = [...new Set(feed.items.map(deviceOf))].sort();
  return (
    <State
      loading={feed.loading && !feed.items.length}
      error={feed.items.length ? null : feed.error}
      retry={feed.refresh}
    >
      <RecordList
        id="sign-ins"
        label={text("security_history", "Security history")}
        items={feed.items}
        keyOf={(item) => String(item.id)}
        nameOf={deviceOf}
        textOf={(item) => `${deviceOf(item)} ${item.ip ?? ""}`}
        columns={[
          {
            id: "device",
            label: text("device", "Device"),
            value: deviceOf,
            show: (item) => (
              <span className={styles.cell}>
                <DeviceIcon agent={item.userAgent || ""} />
                <span>{deviceOf(item)}</span>
              </span>
            ),
            fixed: true,
          },
          { id: "ip", label: "IP", value: (item) => item.ip ?? "" },
          {
            id: "date",
            label: text("date", "Date"),
            value: (item) => item.createdAt,
            show: (item) => moment(item.createdAt),
          },
        ]}
        filters={[
          {
            id: "device",
            label: text("device", "Device"),
            options: devices.map((name) => ({
              id: name,
              label: name,
              match: (item: SignIn) => deviceOf(item) === name,
            })),
          },
          age,
        ]}
        initial={{ sort: "date", down: true }}
        exportName="genyxo-sign-ins"
        empty={<p>{text("no_security_history", "No sign-in history yet.")}</p>}
        more={<More feed={feed} />}
      />
    </State>
  );
}

export function ArchivedChats() {
  const { text } = useAccountText();
  const { moment } = useMoments();
  const { notify, report, confirm } = useFeedback();
  const feed = useFeed<Chat>(loadArchive);
  const age = useAgeFilter<Chat>((item) => item.createdAt);
  const nameOf = (item: Chat) =>
    item.title || text("untitled_chat", "Untitled chat");
  const open = (item: Chat) => location.assign(`/c/${item.publicId}`);
  const archive = (items: readonly Chat[], archived: boolean) =>
    runAll(items, ({ id }) =>
      send(`chat/workspace/conversations/${id}`, "PATCH", { archived }),
    ).finally(() =>
      document.dispatchEvent(new CustomEvent("genyxo:workspace-refresh")),
    );
  const hide = (items: readonly Chat[]) => {
    const gone = new Set(items.map(({ id }) => id));
    feed.change((rows) => rows.filter(({ id }) => !gone.has(id)));
  };
  const failed = (error: unknown) => {
    report(error);
    feed.reload();
  };
  const restore = (items: readonly Chat[]) => {
    hide(items);
    void archive(items, false).then(() => {
      feed.reload();
      notify(text("chats_restored", "Back in your chats"), {
        label: text("undo", "Undo"),
        run: () => void archive(items, true).then(feed.reload, failed),
      });
    }, failed);
  };
  const remove = (items: readonly Chat[]) =>
    confirm({
      title: text("chats_delete_question", "Delete chats?"),
      body: fill(
        text("chats_delete_help", "Chats: {count}. They cannot be restored."),
        { count: items.length },
      ),
      action: text("delete", "Delete"),
      onConfirm: () => {
        hide(items);
        void runAll(items, ({ id }) =>
          send(`chat/workspace/conversations/${id}`, "DELETE"),
        ).then(() => {
          feed.reload();
          notify(text("deleted", "Deleted"));
        }, failed);
      },
    });
  const back = text("restore_chat", "Restore chat");
  return (
    <State
      loading={feed.loading && !feed.items.length}
      error={feed.items.length ? null : feed.error}
      retry={feed.refresh}
    >
      <RecordList
        id="archive"
        label={text("archive", "Archived chats")}
        items={feed.items}
        keyOf={(item) => String(item.id)}
        nameOf={nameOf}
        columns={[
          {
            id: "name",
            label: text("list_chat", "Chat"),
            value: nameOf,
            show: (item) => <Cell icon="chat">{nameOf(item)}</Cell>,
            fixed: true,
          },
          {
            id: "date",
            label: text("date", "Date"),
            value: (item) => item.createdAt,
            show: (item) => moment(item.createdAt),
          },
        ]}
        filters={[age]}
        initial={{ sort: "date", down: true }}
        onOpen={open}
        menu={(item) => [
          {
            label: text("open_chat", "Open the chat"),
            icon: "chat",
            run: () => open(item),
          },
          { label: back, icon: "restore", run: () => restore([item]) },
          {
            label: text("delete", "Delete"),
            icon: "trash",
            danger: true,
            run: () => remove([item]),
          },
        ]}
        bulk={[
          { label: back, icon: "restore", run: restore },
          {
            label: text("delete", "Delete"),
            icon: "trash",
            danger: true,
            run: remove,
          },
        ]}
        empty={<p>{text("no_archived_chats", "No archived chats.")}</p>}
        more={<More feed={feed} />}
      />
    </State>
  );
}
