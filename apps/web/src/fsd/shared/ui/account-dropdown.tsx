"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { AccountPanel } from "./account-panel";
import { formatCredits } from "@/shared/lib/format-credits";
import { useLanguage, LANGUAGES, LANGUAGE_NAMES } from "@/shared/i18n";
import { WorkspaceIcon } from "./workspace";
import { Avatar } from "./Avatar";
import styles from "./account-dropdown.module.css";

export type AccountDropdownProfile = {
  name?: string;
  email: string;
  avatar?: string;
  credits: number | string;
  role?: string;
};
type Props = {
  profile?: AccountDropdownProfile | null;
  trigger: HTMLElement;
  keyboard: boolean;
  onClose: () => void;
  onNavigate?: (url: string) => void;
  onSignOut?: () => void;
  unreadCount?: number;
};
/** Shared account menu used by every signed-in navbar. */
export function AccountDropdown({
  profile,
  trigger,
  keyboard,
  onClose,
  onNavigate,
  onSignOut,
  unreadCount,
}: Props) {
  const { t, lang, preference, changeLanguage } = useLanguage();
  const [page, setPage] = useState<"main" | "language" | "help">("main");
  const [pending, setPending] = useState("");
  const [failed, setFailed] = useState("");
  const view = useRef<HTMLDivElement>(null);
  const previous = useRef(page);
  useLayoutEffect(() => {
    const root = view.current!;
    const from = previous.current;
    previous.current = page;
    root.parentElement!.scrollTop = 0;
    const focus =
      page === "main"
        ? root.querySelector<HTMLElement>('[data-page="' + from + '"]')
        : root.querySelector<HTMLElement>("[aria-checked=true], [data-first]");
    focus?.focus({ preventScroll: true });
  }, [page]);
  const back = () => {
    setFailed("");
    setPage("main");
  };
  const select = async (code: string) => {
    if (pending) return;
    setFailed("");
    if (code === preference) return back();
    setPending(code);
    const ok = await changeLanguage(code, { strict: true });
    setPending("");
    if (ok) back();
    else setFailed(code);
  };
  const link = (url: string) => ({
    href: url,
    role: "menuitem",
    tabIndex: -1,
    onClick: (event: React.MouseEvent<HTMLAnchorElement>) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      onClose();
      if (onNavigate && url.startsWith("/")) {
        event.preventDefault();
        onNavigate(url);
      }
    },
  });
  const language = t("menu.language", "Language");
  const help = t("account.help_support", "Help & support");
  const label =
    page === "main"
      ? t("account.profile_menu", "Profile menu")
      : page === "language"
        ? language
        : help;
  const chevron = <WorkspaceIcon name="chevron" size={16} />;
  return (
    <AccountPanel
      trigger={trigger}
      keyboard={keyboard}
      onClose={onClose}
      label={label}
      onBack={page === "main" ? undefined : back}
    >
      <div key={page} ref={view} className={styles.view} data-view={page}>
        {page === "main" ? (
          <>
            <a
              {...link("/profile#profile")}
              className={styles.identity}
              title={t("account.profile", "Profile")}
            >
              <Avatar
                name={profile?.name || profile?.email || "G"}
                src={profile?.avatar}
                size={38}
              />
              <span>
                <strong>{profile?.name || profile?.email}</strong>
                <small title={profile?.email}>{profile?.email}</small>
              </span>
              {chevron}
            </a>
            <div className={styles.balance}>
              <a
                {...link("/profile#billing")}
                className={styles.amount}
                title={t("account.billing", "Credits & billing")}
              >
                <small>
                  {t("account.available_credits", "Available credits")}
                </small>
                <strong key={profile?.credits}>
                  {formatCredits(profile?.credits, lang)}
                </strong>
              </a>
              <a {...link("/checkout")} className={styles.buy}>
                {t("account.add_credits", "Add credits")}
              </a>
            </div>
            <a {...link("/notifications")} className={styles.item}>
              <WorkspaceIcon name="bell" size={18} />
              <span>{t("menu.notifications", "Notifications")}</span>
              {!!unreadCount && (
                <b className={styles.badge}>
                  {unreadCount > 99 ? "99+" : unreadCount}
                </b>
              )}
            </a>
            <button
              role="menuitem"
              tabIndex={-1}
              className={styles.item}
              data-page="language"
              onClick={() => setPage("language")}
            >
              <WorkspaceIcon name="globe" size={18} />
              <span>{language}</span>
              <small lang={lang}>{LANGUAGE_NAMES[lang]}</small>
              {chevron}
            </button>
            <button
              role="menuitem"
              tabIndex={-1}
              className={styles.item}
              data-page="help"
              onClick={() => setPage("help")}
            >
              <WorkspaceIcon name="help" size={18} />
              <span>{help}</span>
              {chevron}
            </button>
            {profile?.role === "admin" && (
              <a {...link("/admin")} className={styles.item}>
                <WorkspaceIcon name="settings" size={18} />
                {t("account.admin_dashboard", "Admin dashboard")}
              </a>
            )}
            <div className={styles.divider} role="separator" />
            <button
              role="menuitem"
              tabIndex={-1}
              className={styles.item + " " + styles.logout}
              onClick={onSignOut}
            >
              <WorkspaceIcon name="logout" size={18} />
              {t("account.sign_out", "Sign out")}
            </button>
          </>
        ) : (
          <>
            <button
              role="menuitem"
              tabIndex={-1}
              className={styles.item + " " + styles.back}
              aria-label={t("account.back", "Back")}
              onClick={back}
            >
              {chevron}
              {label}
            </button>
            {page === "help" ? (
              <>
                <a {...link("/support")} className={styles.item} data-first>
                  <WorkspaceIcon name="help" size={18} />
                  {t("menu.help", "Help Center")}
                </a>
                <a {...link("mailto:info@genyxo.com")} className={styles.item}>
                  <WorkspaceIcon name="mail" size={18} />
                  {t("menu.contact", "Contact us")}
                </a>
              </>
            ) : (
              <>
                {(["auto", ...LANGUAGES] as const).map((code) => (
                  <button
                    key={code}
                    role="menuitemradio"
                    tabIndex={-1}
                    aria-checked={preference === code}
                    aria-disabled={!!pending}
                    className={styles.item}
                    onClick={() => void select(code)}
                  >
                    <span lang={code === "auto" ? lang : code}>
                      {code === "auto"
                        ? t("account.auto_detect", "Auto-detect")
                        : LANGUAGE_NAMES[code]}
                    </span>
                    {pending === code ? (
                      <b aria-busy="true">…</b>
                    ) : preference === code ? (
                      <WorkspaceIcon name="check" size={18} />
                    ) : null}
                  </button>
                ))}
                {failed && (
                  <div role="alert" className={styles.error}>
                    {t("account.language_error", "Cannot load language.")}
                    <button
                      role="menuitem"
                      tabIndex={-1}
                      onClick={() => void select(failed)}
                    >
                      {t("checkout.retry", "Try again")}
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </AccountPanel>
  );
}
