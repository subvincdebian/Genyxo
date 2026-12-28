"use client";
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceIcon, WorkspaceMenu } from "./workspace";
import { Avatar } from "./Avatar";
import styles from "./account-dropdown.module.css";

export type AccountDropdownProfile = {
  name?: string;
  email: string;
  avatar?: string;
  credits: number | string;
  role?: string;
  staff?: boolean;
};
type Props = {
  profile?: AccountDropdownProfile | null;
  trigger?: HTMLElement | null;
  onClose?: () => void;
  onNavigate?: (url: string) => void;
  onSignOut?: () => void;
  unreadCount?: number;
};
/** Shared account menu used by every signed-in navbar. */
export function AccountDropdown({
  profile,
  trigger,
  onClose = () => {},
  onNavigate,
  onSignOut,
  unreadCount,
}: Props) {
  const { t, lang } = useLanguage();
  const [opening, setOpening] = useState(false);
  const first = useRef<HTMLAnchorElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      first.current?.focus({ preventScroll: true }),
    );
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", escape);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  const navigate = (
    event: React.MouseEvent<HTMLAnchorElement>,
    url: string,
  ) => {
    if (
      !onNavigate ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    onClose();
    onNavigate(url);
  };
  const openPortal = async () => {
    setOpening(true);
    const url = await fetch("/api/staff-api/portal-link", {
      method: "POST",
      cache: "no-store",
    })
      .then(async (response) => {
        const answer = (await response.json()) as { url?: string };
        return response.ok ? answer.url : undefined;
      })
      .catch(() => undefined);
    if (url) {
      window.location.assign(url);
      return;
    }
    setOpening(false);
    document.dispatchEvent(
      new CustomEvent("genyxo:toast", {
        detail: {
          message: t("staff.error_general", "Something went wrong. Try again."),
          type: "error",
        },
      }),
    );
  };
  const links = [
    ["/profile#profile", "user", t("account.profile", "Profile")],
    ["/notifications", "bell", t("menu.notifications", "Notifications")],
    ["/support", "help", t("account.help_support", "Help & support")],
    ["/profile#language", "globe", t("menu.language", "Language")],
    ["mailto:info@genyxo.com", "mail", t("menu.contact", "Contact us")],
  ];
  const content = (
    <>
      <div className={styles.identity}>
        <Avatar
          name={profile?.name || profile?.email || "G"}
          src={profile?.avatar}
          size={40}
        />
        <div>
          <strong>{profile?.name || "-"}</strong>
          <small>{profile?.email || ""}</small>
        </div>
      </div>
      <div className={styles.balance}>
        <a
          href="/profile#billing"
          onClick={(event) => navigate(event, "/profile#billing")}
          className={styles.amount}
          aria-label={t("account.billing", "Credits & billing")}
        >
          <WorkspaceIcon name="gem" size={20} />
          <strong>
            {new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(
              Number(profile?.credits || 0),
            )}
          </strong>
        </a>
        <span>{t("account.available_credits", "Available credits")}</span>
        <a
          className={styles.buy}
          href="/#products"
          onClick={(event) => navigate(event, "/#products")}
        >
          {t("account.buy_credits", "Buy credits")}
        </a>
      </div>
      {links.map(([url, icon, label], index) => (
        <a
          ref={index === 0 ? first : undefined}
          role="menuitem"
          key={url}
          href={url}
          onClick={(event) => navigate(event, url)}
          className={styles.item}
        >
          <WorkspaceIcon name={icon} size={19} />
          <span>{label}</span>
          {icon === "bell" && Boolean(unreadCount) && (
            <span className={styles.badge}>
              {unreadCount! > 99 ? "99+" : unreadCount}
            </span>
          )}
        </a>
      ))}
      {profile?.staff && (
        <button
          type="button"
          role="menuitem"
          className={styles.item}
          disabled={opening}
          aria-busy={opening}
          onClick={() => void openPortal()}
        >
          <WorkspaceIcon name="settings" size={19} />
          <span>{t("account.admin_dashboard", "Admin dashboard")}</span>
        </button>
      )}
      <div className={styles.divider} />
      <button
        type="button"
        role="menuitem"
        className={`${styles.item} ${styles.logout}`}
        onClick={onSignOut}
      >
        <WorkspaceIcon name="logout" size={19} />
        <span>{t("account.sign_out", "Sign out")}</span>
      </button>
    </>
  );
  return (
    <WorkspaceMenu trigger={trigger} className={styles.menu} onClose={onClose}>
      {content}
    </WorkspaceMenu>
  );
}
