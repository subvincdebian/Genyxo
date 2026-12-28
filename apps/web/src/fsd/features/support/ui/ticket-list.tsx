"use client";
import { useEffect, useState } from "react";
import { useLanguage } from "@/shared/i18n";
import { Bone, bones, SkeletonShell } from "@/shared/ui/Skeleton";
import { Select } from "@/shared/ui/Select";
import { useTickets } from "../model/use-support";
import { STATUSES, TicketBadges, When } from "./ticket-parts";
import styles from "./support-content.module.css";

export function TicketList({
  account,
  onOpen,
}: {
  account: string;
  onOpen: (id: number) => void;
}) {
  const { t } = useLanguage();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const list = useTickets(account, { q, status });
  const tickets = list.data?.pages.flatMap(({ items }) => items) ?? [];
  const filtered = Boolean(q || status);

  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim().slice(0, 100)), 300);
    return () => clearTimeout(timer);
  }, [text]);

  return (
    <section aria-labelledby="supportHistoryTitle">
      <h2 id="supportHistoryTitle" className={styles.sectionTitle}>
        {t("support.history_title", "Your requests")}
      </h2>
      {(tickets.length > 0 || filtered || text) && (
        <div className={styles.filters}>
          <input
            type="search"
            className={styles.input}
            aria-label={t("support.search", "Search your requests")}
            placeholder={t("support.search", "Search your requests")}
            maxLength={100}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <Select
            aria-label={t("support.filter_status", "Status")}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">{t("support.status_all", "All requests")}</option>
            {STATUSES.map(({ value, label }) => (
              <option key={value} value={value}>
                {t(`support.status_${value.toLowerCase()}`, label)}
              </option>
            ))}
          </Select>
        </div>
      )}
      <div id="ticketList" className={styles.list} aria-live="polite">
        {list.isPending ? (
          <SkeletonShell label={t("support.loading", "Loading tickets...")}>
            {bones(3, (index) => (
              <div className={styles.ticket} key={index}>
                <Bone width={`${36 + index * 8}%`} height={16} />
                <Bone width={150} height={11} />
              </div>
            ))}
          </SkeletonShell>
        ) : list.isError && !tickets.length ? (
          <div role="alert" className={styles.empty}>
            <p>{t("support.error_loading", "Your requests did not load.")}</p>
            <button
              type="button"
              className={styles.quiet}
              onClick={() => void list.refetch()}
            >
              {t("support.retry", "Try again")}
            </button>
          </div>
        ) : tickets.length === 0 ? (
          <p className={styles.empty}>
            {filtered
              ? t("support.nothing_found", "Nothing matches your search.")
              : t("support.no_tickets", "You have no requests yet.")}
          </p>
        ) : (
          tickets.map((ticket) => (
            <article key={ticket.id} className={styles.ticket}>
              <header className={styles.ticketHeader}>
                <h3 className={styles.ticketTitle}>
                  <button type="button" onClick={() => onOpen(ticket.id)}>
                    <span className={styles.ticketId}>#{ticket.id}</span>
                    {ticket.subject}
                  </button>
                </h3>
                <TicketBadges
                  status={ticket.status}
                  priority={ticket.priority}
                />
              </header>
              <p className={styles.meta}>
                <When at={ticket.updatedAt ?? ticket.createdAt} />
              </p>
            </article>
          ))
        )}
        {list.hasNextPage && (
          <button
            type="button"
            className={styles.quiet}
            disabled={list.isFetchingNextPage}
            aria-busy={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            {list.isFetchNextPageError
              ? t("support.retry", "Try again")
              : t("support.load_more", "Show more")}
          </button>
        )}
      </div>
    </section>
  );
}
