import { useCallback, useDeferredValue, useState } from "react";
import { api } from "../../../src/workspace/api";
import type { Conversation } from "../../../src/workspace/contracts";
import { usePreferences } from "../../../src/workspace/preferences-context";
import { timeAgo } from "../../../src/workspace/time-ago";
import { Icon, Loading, Problem } from "../../../src/workspace/ui";
import { useRemote } from "../../../src/workspace/use-remote";

export function History({
  current,
  onOpen,
}: {
  current: number | null;
  onOpen: (conversation: Conversation) => void;
}) {
  const { t, locale, explain } = usePreferences();
  const [words, setWords] = useState("");
  const search = useDeferredValue(words.trim());
  const load = useCallback(
    () => api.conversations(search ? { search } : {}),
    [search],
  );
  const { data, error, loading, reload } = useRemote(load);
  const label = t("Search chats", "Поиск по чатам");
  return (
    <div className="gp-history">
      <label className="gx-search">
        <Icon name="search" />
        <input
          autoFocus
          type="search"
          value={words}
          placeholder={label}
          aria-label={label}
          onChange={(event) => setWords(event.target.value)}
        />
      </label>
      <div className="gp-scroll">
        {data ? (
          data.items.length ? (
            <ul aria-busy={loading}>
              {data.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={item.id === current || undefined}
                    onClick={() => onOpen(item)}
                  >
                    <span>{item.title || t("New chat", "Новый чат")}</span>
                    <time dateTime={item.lastActivityAt}>
                      {timeAgo(
                        new Date(item.lastActivityAt),
                        new Date(),
                        locale,
                        t("now", "сейчас"),
                      )}
                    </time>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="gp-none">
              {search
                ? t("Nothing found", "Ничего не найдено")
                : t("No chats yet", "Чатов пока нет")}
            </p>
          )
        ) : error ? (
          <Problem text={explain(error)} onRetry={() => void reload()} />
        ) : (
          <Loading rows={6} />
        )}
      </div>
    </div>
  );
}
