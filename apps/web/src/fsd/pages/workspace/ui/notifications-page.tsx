"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useNotifications, type NotificationItem } from "@/features/notifications";
import { useLanguage } from "@/shared/i18n";
import {
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
} from "@/shared/lib/notification-settings";
import { useUndo } from "@/shared/lib/use-undo";
import { UndoBar } from "@/shared/ui/UndoBar";
import { WorkspaceIcon, WorkspaceMenu, WorkspaceTooltip } from "@/shared/ui/workspace";
import { FilterMenu, NoMatches, filterGroup, includesText } from "./filter-menu";
import { SearchButton, useQueryState } from "./page-tools";
import { RowsSkeleton } from "./skeletons";
import styles from "./notifications-page.module.css";

const ICONS: Readonly<Record<NotificationCategory, string>> = {
  responses: "chat",
  scheduled: "clock",
  support: "help",
  billing: "wallet",
  security: "lock",
  product: "sparkles",
};
const KINDS = ["all", ...NOTIFICATION_CATEGORIES.map((item) => item.id)] as const;

const dayStart = (value: Date) =>
  new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();

function groupByDay(items: readonly NotificationItem[]) {
  return [...Map.groupBy(items, (item) => dayStart(new Date(item.createdAt)))].toSorted(
    ([a], [b]) => b - a,
  );
}

export function WorkspaceNotificationsPage() {
  const { t, lang } = useLanguage();
  const list = useNotifications();
  const undo = useUndo();
  const [state, setState] = useQueryState<"all" | "unread">("state", "all", ["all", "unread"]);
  const [kind, setKind] = useQueryState<(typeof KINDS)[number]>("type", "all", KINDS);
  const [search, setSearch] = useQueryState<string>("q", "");
  const [searchKey, setSearchKey] = useState(0);
  const [menu, setMenu] = useState<HTMLElement | null>(null);

  const formats = useMemo(
    () => ({
      day: new Intl.DateTimeFormat(lang, { day: "numeric", month: "long", year: "numeric" }),
      time: new Intl.DateTimeFormat(lang, { timeStyle: "short" }),
      relative: new Intl.RelativeTimeFormat(lang, { numeric: "auto" }),
    }),
    [lang],
  );
  const dayName = (day: number) => {
    const distance = Math.round((day - dayStart(new Date())) / 86_400_000);
    const name =
      distance === 0 || distance === -1
        ? formats.relative.format(distance, "day")
        : formats.day.format(day);
    return name.charAt(0).toLocaleUpperCase(lang) + name.slice(1);
  };

  const unread = list.items.filter((item) => !item.isRead);
  const shown = list.items.filter(
    (item) =>
      (state === "all" || !item.isRead) &&
      (kind === "all" || item.category === kind) &&
      includesText(search, item.title, item.message),
  );
  const reset = () => {
    setState("all");
    setKind("all");
    setSearch("");
    setSearchKey((value) => value + 1);
  };
  const readAll = () => {
    const ids = unread.map((item) => item.id);
    list.showRead(ids, true);
    undo.run({
      label: t("notifications.read_all_success", "All marked as read"),
      commit: () => void list.commitReadAll(ids),
      revert: () => list.showRead(ids, false),
    });
  };
  const remove = (items: readonly NotificationItem[], all = false) => {
    list.hide(items.map((item) => item.id));
    undo.run({
      label: all
        ? t("notifications.deleted_all", "All notifications deleted")
        : t("notifications.deleted", "Notification deleted"),
      commit: () => void list.commitDelete(items, all),
      revert: () => list.restore(items),
    });
  };

  return (
    <section className={`wp-page ${styles.page}`} aria-labelledby="notifications-title">
      <header className={styles.head}>
        <h1 id="notifications-title">{t("account.notifications", "Notifications")}</h1>
        {list.items.length > 0 && (
          <div className="lb-toolbar">
            <SearchButton
              key={searchKey}
              value={search}
              onChange={setSearch}
              label={t("notifications.search", "Search notifications")}
            />
            <FilterMenu
              groups={[
                filterGroup(
                  t("notifications.show", "Show"),
                  state,
                  [
                    ["all", t("notifications.all", "All")],
                    ["unread", t("notifications.unread", "Unread")],
                  ],
                  setState,
                ),
                filterGroup(
                  t("notifications.type", "Type"),
                  kind,
                  [
                    ["all", t("notifications.any_type", "Any type")],
                    ...NOTIFICATION_CATEGORIES.map(
                      (item) => [item.id, t(`account.notify_${item.id}`, item.title)] as const,
                    ),
                  ],
                  setKind,
                ),
              ]}
            />
            <WorkspaceTooltip label={t("notifications.more", "More actions")} side="bottom">
              <button
                type="button"
                className="lb-icon"
                aria-label={t("notifications.more", "More actions")}
                aria-haspopup="menu"
                aria-expanded={Boolean(menu)}
                onClick={(event) => setMenu(menu ? null : event.currentTarget)}
              >
                <WorkspaceIcon name="more" size={20} />
              </button>
            </WorkspaceTooltip>
            <button type="button" className="lb-create" disabled={!unread.length} onClick={readAll}>
              <WorkspaceIcon name="check" size={16} />
              {t("notifications.mark_all_btn", "Mark all read")}
            </button>
          </div>
        )}
      </header>

      {menu && (
        <WorkspaceMenu trigger={menu} placement="auto" className="lb-menu" onClose={() => setMenu(null)}>
          <Link role="menuitem" href="/profile#notifications">
            <WorkspaceIcon name="settings" size={17} />
            {t("notifications.settings", "Notification settings")}
          </Link>
          <button
            type="button"
            role="menuitem"
            className="lb-danger"
            onClick={() => {
              setMenu(null);
              remove(list.items, true);
            }}
          >
            <WorkspaceIcon name="trash" size={17} />
            {t("notifications.delete_all", "Delete all")}
          </button>
        </WorkspaceMenu>
      )}

      {list.failed && (
        <p className="wp-error" role="alert">
          {t("notifications.error_marking", "The change was not saved. Try again.")}
        </p>
      )}

      <div id="notifList" aria-live="polite">
        {list.status === "loading" && <RowsSkeleton count={6} />}
        {list.status === "signed-out" && (
          <div className="wp-state">
            <span className="gx-state-icon">
              <WorkspaceIcon name="lock" size={28} />
            </span>
            <h2>{t("notifications.sign_in", "Sign in to see your notifications")}</h2>
            <div className="gx-state-actions">
              <Link className="gx-btn gx-btn-primary" href="/sign-in?next=%2Fnotifications">
                {t("nav.sign_in", "Sign in")}
              </Link>
            </div>
          </div>
        )}
        {list.status === "error" && (
          <div className="wp-state" role="alert">
            <h2>{t("notifications.error_loading", "Notifications did not load")}</h2>
            <button type="button" onClick={list.retry}>
              {t("account.retry", "Try again")}
            </button>
          </div>
        )}
        {list.status === "ready" && !list.items.length && (
          <div className="wp-state">
            <span className="gx-state-icon">
              <WorkspaceIcon name="bell" size={28} />
            </span>
            <h2>{t("notifications.empty_state", "No notifications yet.")}</h2>
            <p>
              {t(
                "notifications.empty_hint",
                "Support replies, finished tasks and payments will appear here.",
              )}
            </p>
          </div>
        )}
        {list.status === "ready" && list.items.length > 0 && !shown.length && (
          <NoMatches onReset={reset} />
        )}
        {list.status === "ready" &&
          groupByDay(shown).map(([day, items]) => (
            <section key={day} aria-labelledby={`day-${day}`}>
              <h2 id={`day-${day}`} className={styles.day}>
                {dayName(day)}
              </h2>
              <ul className={styles.list}>
                {items.map((item) => {
                  const body = (
                    <>
                      <span className={styles.icon}>
                        <WorkspaceIcon name={item.category ? ICONS[item.category] : "bell"} size={18} />
                      </span>
                      <span className={styles.copy}>
                        <strong>{item.title}</strong>
                        <span>{item.message}</span>
                      </span>
                      <span className={styles.time}>
                        {!item.isRead && (
                          <span className={styles.dot}>
                            <span>{t("notifications.unread", "Unread")}</span>
                          </span>
                        )}
                        <time dateTime={item.createdAt}>
                          {item.justReceived
                            ? t("notifications.just_now", "Just now")
                            : formats.time.format(new Date(item.createdAt))}
                        </time>
                      </span>
                    </>
                  );
                  return (
                    <li key={item.id} data-unread={item.isRead ? undefined : ""}>
                      {item.link ? (
                        <Link
                          className={styles.open}
                          href={item.link}
                          onClick={() => void list.markRead(item)}
                        >
                          {body}
                        </Link>
                      ) : (
                        <button
                          type="button"
                          className={styles.open}
                          onClick={() => void list.markRead(item)}
                        >
                          {body}
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.remove}
                        aria-label={`${t("notifications.delete", "Delete")}: ${item.title}`}
                        onClick={() => remove([item])}
                      >
                        <WorkspaceIcon name="trash" size={17} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        {list.status === "ready" && list.hasMore && (
          <p className={styles.more}>
            <button
              type="button"
              disabled={list.loadingMore}
              aria-busy={list.loadingMore}
              onClick={list.loadMore}
            >
              {t("account.load_older", "Load older")}
            </button>
          </p>
        )}
      </div>
      <UndoBar state={undo} />
    </section>
  );
}
