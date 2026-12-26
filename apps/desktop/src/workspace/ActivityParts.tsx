import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { api } from "./api";
import { artifacts, useWorkspace } from "./app-context";
import { kindOf } from "./artifact-types";
import type { Chat } from "./chat-state";
import { useChatDocuments } from "./chat-documents";
import { chatSources } from "./chat-summary";
import { spentTime } from "./chat-work";
import { parseReply } from "./code-agent";
import { codeStore } from "./code-instance";
import type { Helper } from "./code-store";
import type { LibraryItem } from "./contracts";
import { Viewer } from "./Library";
import { Markdown, openExternal } from "./Markdown";
import { PluginLogo } from "./PluginLogo";
import { isInstalled, usePluginActions } from "./plugin-tools";
import { usePreferences } from "./preferences-context";
import { signal } from "./signals";
import {
  Button,
  Dialog,
  Icon,
  Loading,
  Problem,
  Spinner,
  type IconName,
} from "./ui";
import { useRemote } from "./use-remote";

const SHOWN = 5;

export function More({
  open,
  onClick,
}: {
  open: boolean;
  onClick: () => void;
}) {
  const { t } = usePreferences();
  return (
    <button type="button" className="gx-show-more" onClick={onClick}>
      {open ? t("Show less", "Свернуть") : t("Show more", "Показать ещё")}
    </button>
  );
}

function useShort<T>(items: readonly T[]) {
  const [all, setAll] = useState(false);
  return {
    items: all ? items : items.slice(0, SHOWN),
    more: items.length > SHOWN && (
      <More open={all} onClick={() => setAll(!all)} />
    ),
  };
}

export function useChatPlugins(ids: readonly string[]) {
  const wanted = ids.join();
  const load = useCallback(
    () => (wanted ? api.plugins() : Promise.resolve(null)),
    [wanted],
  );
  const { data, reload } = useRemote(load);
  const items = useMemo(() => {
    const used = new Set(wanted.split(","));
    return (data?.items ?? [])
      .filter(
        (plugin) =>
          used.has(plugin.id) && (isInstalled(plugin) || plugin.needsAttention),
      )
      .sort(
        (left, right) =>
          Number(right.needsAttention) - Number(left.needsAttention),
      );
  }, [data, wanted]);
  return { items, reload };
}

export function Connectors({
  items,
  reload,
}: ReturnType<typeof useChatPlugins>) {
  const { t } = usePreferences();
  const { navigate } = useWorkspace();
  const actions = usePluginActions(reload);
  const shown = useShort(items);
  return (
    <>
      {shown.items.map((plugin) => (
        <div key={plugin.id} className="gx-line">
          <span className="gx-line-logo">
            <PluginLogo id={plugin.id} />
          </span>
          <button
            type="button"
            title={plugin.account ?? plugin.description}
            onClick={() => navigate({ page: "plugins", plugin: plugin.id })}
          >
            {plugin.name}
          </button>
          {plugin.needsAttention ? (
            <button
              type="button"
              className="gx-line-action is-warning"
              onClick={() => actions.connect(plugin)}
            >
              {t("Reconnect", "Переподключить")}
            </button>
          ) : (
            <i
              className="gx-line-on"
              role="img"
              aria-label={t("Connected", "Подключено")}
              title={t("Connected", "Подключено")}
            />
          )}
        </div>
      ))}
      {shown.more}
    </>
  );
}

const icons: Readonly<Record<string, IconName>> = {
  image: "image",
  video: "video",
  audio: "sound",
};
type Result = Readonly<{
  key: string;
  name: string;
  at: number;
  item: LibraryItem | null;
  path: string;
  large: boolean;
}>;

export function useResults(chat: Chat | undefined): readonly Result[] {
  const id = chat?.conversationId ?? null;
  const busy = Boolean(chat?.active);
  const kept = useChatDocuments(id);
  const saved = kept.map((file) => file.library ?? 0).join();
  const load = useCallback(async () => {
    void busy;
    void saved;
    if (!id) return [];
    const page = await api.library({ conversationId: id }).catch(() => null);
    return page?.items.filter((item) => item.conversationId === id) ?? null;
  }, [busy, id, saved]);
  const { data, loading } = useRemote(load);
  return useMemo(() => {
    const items = (data ?? []).filter((item) => item.conversationId === id);
    const known = new Set(items.map((item) => item.id));
    return [
      ...items.map((item) => ({
        key: `library:${item.id}`,
        name: item.name,
        at: Date.parse(item.createdAt) || 0,
        item,
        path: "",
        large: false,
      })),
      ...kept
        .filter((file) =>
          file.library === null
            ? true
            : !known.has(file.library) && (loading || data === null),
        )
        .map((file) => ({
          key: `${file.folder}:${file.path}`,
          name: file.name,
          at: file.changed,
          item: null,
          path: file.path,
          large: file.state === "large",
        })),
    ].sort((left, right) => right.at - left.at);
  }, [data, id, kept, loading]);
}

export function Results({ items }: { items: readonly Result[] }) {
  const { t } = usePreferences();
  const [opened, setOpened] = useState<LibraryItem | null>(null);
  const shown = useShort(items);
  return (
    <>
      {shown.items.map((result) => (
        <button
          key={result.key}
          type="button"
          className="gx-line"
          title={
            result.large
              ? t(
                  "Too large for the library, the limit is 1.4 MB",
                  "Слишком большой для библиотеки, предел 1,4 МБ",
                )
              : result.name
          }
          onClick={() =>
            result.item
              ? result.item.artifactId
                ? signal(
                    "artifact",
                    artifacts.open(
                      result.item.artifactId,
                      kindOf(result.item.url),
                      result.item.name,
                    ),
                  )
                : setOpened(result.item)
              : signal("file-view", result.path)
          }
        >
          <Icon name={icons[result.item?.type ?? ""] ?? "file"} />
          <span>{result.name.split("/").at(-1)}</span>
          {!result.item && (
            <small>{t("on this computer", "на компьютере")}</small>
          )}
        </button>
      ))}
      {shown.more}
      {opened && <Viewer item={opened} onClose={() => setOpened(null)} />}
    </>
  );
}

type SourceList = ReturnType<typeof chatSources>;
export function Sources({ attached, sites }: SourceList) {
  const shown = useShort([
    ...attached.map((file) => (
      <div key={`file:${file.name}`} className="gx-line">
        <Icon name={file.mimeType.startsWith("image/") ? "image" : "file"} />
        <span title={file.name}>{file.name}</span>
      </div>
    )),
    ...sites.map(({ url, host }) => (
      <button
        key={url}
        type="button"
        className="gx-line"
        title={url}
        onClick={() => openExternal(url)}
      >
        <Icon name="globe" />
        <span>{host}</span>
        <Icon name="external" />
      </button>
    )),
  ]);
  return (
    <>
      {shown.items}
      {shown.more}
    </>
  );
}

export function useAgents(conversation: number | null): readonly Helper[] {
  const all = useSyncExternalStore(codeStore.subscribe, codeStore.agents);
  return useMemo(() => {
    const mine = all
      .filter((helper) => helper.parent === conversation)
      .reverse()
      .sort((left, right) => right.startedAt - left.startedAt);
    return [
      ...mine.filter((helper) => helper.state === "running"),
      ...mine.filter((helper) => helper.state !== "running"),
    ];
  }, [all, conversation]);
}

function Report({ helper, onClose }: { helper: Helper; onClose: () => void }) {
  const { t, explain } = usePreferences();
  const known = useSyncExternalStore(codeStore.subscribe, () =>
    codeStore.report(helper.id),
  );
  const load = useCallback(async () => {
    if (known || !helper.conversationId || helper.state === "running")
      return known ?? "";
    const { items } = await api.messages(helper.conversationId);
    const answer = items.filter((item) => item.role === "assistant").at(-1);
    return parseReply(answer?.content ?? "").prose;
  }, [helper.conversationId, helper.state, known]);
  const { data, error, reload } = useRemote(load);
  return (
    <Dialog title={helper.title} className="is-wide" onClose={onClose}>
      {(close) => (
        <>
          <div className="gx-viewer">
            {error !== null ? (
              <Problem text={explain(error)} onRetry={() => void reload()} />
            ) : data === null ? (
              <Loading rows={7} shape="document" />
            ) : data ? (
              <Markdown source={data} />
            ) : (
              <p className="gx-block-text">
                {helper.state === "running"
                  ? t(
                      "The subagent is still working. Its report will appear here.",
                      "Субагент ещё работает. Его отчёт появится здесь.",
                    )
                  : t(
                      "The subagent left no report.",
                      "Субагент не оставил отчёта.",
                    )}
              </p>
            )}
          </div>
          <footer className="gx-dialog-actions">
            <Button tone="primary" onClick={close}>
              {t("Done", "Готово")}
            </Button>
          </footer>
        </>
      )}
    </Dialog>
  );
}

export function Agents({ items }: { items: readonly Helper[] }) {
  const { t } = usePreferences();
  const [opened, setOpened] = useState<string | null>(null);
  const shown = useShort(items);
  const helper = items.find((item) => item.id === opened);
  const note = (item: Helper) =>
    item.state === "failed"
      ? t("Failed", "Ошибка")
      : item.state === "stopped"
        ? t("Stopped", "Остановлен")
        : item.finishedAt
          ? spentTime(item.finishedAt - item.startedAt, t("en", "ru"))
          : null;
  return (
    <>
      {shown.items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="gx-line"
          data-state={item.state}
          title={item.title}
          onClick={() => setOpened(item.id)}
        >
          {item.state === "running" ? (
            <Spinner />
          ) : (
            <Icon name={item.state === "done" ? "check" : "agent"} />
          )}
          <span>{item.title}</span>
          {note(item) && <small>{note(item)}</small>}
        </button>
      ))}
      {shown.more}
      {helper && <Report helper={helper} onClose={() => setOpened(null)} />}
    </>
  );
}
