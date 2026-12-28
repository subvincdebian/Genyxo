"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  useFormat,
  useStaff,
  useStaffQuery,
  useWords,
  withQuery,
  type SearchResult,
} from "@/features/admin";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import styles from "./portal.module.css";

export function useSettled(value: string, wait = 280) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), wait);
    return () => clearTimeout(timer);
  }, [value, wait]);
  return settled;
}

export function GlobalSearch() {
  const w = useWords();
  const format = useFormat();
  const { href, can } = useStaff();
  const box = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const q = useSettled(text.trim());
  const ready = q.length > 1 || /^\d+$/.test(q);
  const found = useStaffQuery<SearchResult>(
    ready ? withQuery("search", { q }) : null,
  );
  const groups = [
    {
      name: "nav_users",
      rows: (found.data?.users ?? []).map((user) => ({
        id: user.id,
        to: can("users.read")
          ? `/users/${user.id}`
          : `/users?q=${encodeURIComponent(user.email)}`,
        title: user.name || user.email,
        hint: user.name ? user.email : `#${user.id}`,
      })),
    },
    {
      name: "nav_payments",
      rows: (found.data?.payments ?? []).map((payment) => ({
        id: payment.id,
        to: `/payments?q=${payment.id}`,
        title: `#${payment.id} · ${format.money(Number(payment.amount))}`,
        hint: payment.email ?? "",
      })),
    },
    {
      name: "nav_support",
      rows: (found.data?.tickets ?? []).map((ticket) => ({
        id: ticket.id,
        to: `/support?ticket=${ticket.id}`,
        title: ticket.subject,
        hint: `#${ticket.id}`,
      })),
    },
  ].filter(({ rows }) => rows.length);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !box.current?.contains(event.target))
        setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  return (
    <div
      ref={box}
      className={styles.search}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setOpen(false);
          box.current?.querySelector("input")?.focus();
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const stops = [
          ...(box.current?.querySelectorAll<HTMLElement>("input, a") ?? []),
        ];
        const index = stops.indexOf(document.activeElement as HTMLElement);
        const next = stops[index + (event.key === "ArrowDown" ? 1 : -1)];
        if (next) {
          event.preventDefault();
          next.focus();
        }
      }}
    >
      <WorkspaceIcon name="search" size={17} />
      <input
        type="search"
        value={text}
        placeholder={w("search_all")}
        aria-label={w("search_all")}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
        }}
      />
      {open && ready && (
        <div className={styles.results} aria-live="polite">
          {groups.map(({ name, rows }) => (
            <div key={name}>
              <p>{w(name)}</p>
              {rows.map((row) => (
                <Link
                  key={row.id}
                  href={href(row.to)}
                  prefetch={false}
                  onClick={() => {
                    setOpen(false);
                    setText("");
                  }}
                >
                  <span>{row.title}</span>
                  <small>{row.hint}</small>
                </Link>
              ))}
            </div>
          ))}
          {!groups.length && (
            <p>
              {w(
                found.isError
                  ? "error_general"
                  : found.isFetching
                    ? "loading"
                    : "nothing_found",
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
