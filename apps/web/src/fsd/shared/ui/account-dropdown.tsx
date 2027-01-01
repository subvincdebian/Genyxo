"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccountPanel } from "./account-panel";
import { formatCredits } from "@/shared/lib/format-credits";
import { Spinner } from "./Spinner";
import {
  useLanguage,
  detectLanguage,
  type Language,
  LANGUAGES,
  LANGUAGE_NAMES,
} from "@/shared/i18n";
import { WorkspaceIcon } from "./workspace";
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
  trigger: HTMLElement;
  keyboard: boolean;
  onClose: () => void;
  onNavigate?: (url: string) => void;
  onSignOut?: () => void;
  unreadCount?: number;
};
type Choice = Language | "auto";

function Email({ email }: { email: string }) {
  const { t } = useLanguage();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 1800);
    return () => clearTimeout(timeout);
  }, [notice]);
  const at = email.lastIndexOf("@");
  return (
    <button
      className={styles.email}
      role="menuitem"
      tabIndex={-1}
      aria-live="polite"
      aria-label={
        notice || t("account.copy_email", "Copy email") + " · " + email
      }
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(email);
          setNotice(t("account.copied", "Copied"));
        } catch {
          setNotice(t("account.copy_failed", "Copy failed"));
        }
      }}
    >
      {notice ? (
        <span>{notice}</span>
      ) : (
        <>
          <span>{at > 0 ? email.slice(0, at) : email}</span>
          {at > 0 && <span>{email.slice(at)}</span>}
        </>
      )}
      <WorkspaceIcon name="copy" size={13} />
    </button>
  );
}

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
  const [failed, setFailed] = useState<Choice | null>(null);
  const email = profile?.email;
  const initials = (profile?.name || email || "G")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("")
    .toLocaleUpperCase();
  const autoName = LANGUAGE_NAMES[detectLanguage()];
  const retry = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (failed) retry.current?.scrollIntoView({ block: "nearest" });
  }, [failed]);
  const view = useRef<HTMLDivElement>(null);
  const previous = useRef(page);
  useLayoutEffect(() => {
    const root = view.current!;
    const from = previous.current;
    previous.current = page;
    const scroller = root.closest("section")!;
    scroller.scrollTop = 0;
    const focus =
      page === "main"
        ? root.querySelector<HTMLElement>('[data-page="' + from + '"]')
        : root.querySelector<HTMLElement>("[aria-checked=true], [data-first]");
    focus?.focus({ preventScroll: true });
    if (
      focus &&
      focus.getBoundingClientRect().bottom >
        scroller.getBoundingClientRect().bottom
    )
      focus.scrollIntoView({ block: "nearest" });
  }, [page]);
  const back = () => {
    setFailed(null);
    setPage("main");
  };
  const [opening, setOpening] = useState(false);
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
  const select = async (code: Choice) => {
    if (pending) return;
    const source = view.current;
    setFailed(null);
    if (code === preference) return back();
    setPending(code);
    const ok = await changeLanguage(code, { strict: true });
    setPending("");
    // The user may have left and even reopened the language screen during the fetch.
    if (!source || view.current !== source) return;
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
      page={page}
      onBack={page === "main" ? undefined : back}
    >
      <div key={page} ref={view} className={styles.view} data-view={page}>
        {page === "main" ? (
          <>
            <div className={styles.identity}>
              <a
                {...link("/profile#profile")}
                className={styles.profile}
                aria-label={
                  t("account.profile", "Profile") +
                  " · " +
                  (profile?.name || email)
                }
              >
                {profile?.avatar ? (
                  <Avatar
                    name={profile.name || profile.email || "G"}
                    src={profile.avatar}
                    size={38}
                  />
                ) : (
                  <span aria-hidden="true" className={styles.initials}>
                    {initials}
                  </span>
                )}
                <strong>{profile?.name || email?.split("@")[0]}</strong>
                {chevron}
              </a>
              {email && <Email email={email} />}
            </div>
            <div className={styles.balance}>
              <a
                {...link("/profile#usage")}
                className={styles.amount}
                aria-label={
                  t("account.credit_usage", "Credit usage") +
                  " · " +
                  formatCredits(profile?.credits, lang)
                }
              >
                <small>
                  {t("account.available_credits", "Available credits")}
                </small>
                <strong key={profile?.credits}>
                  {formatCredits(profile?.credits, lang)}
                  {chevron}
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
            <a {...link("/profile#general")} className={styles.item}>
              <WorkspaceIcon name="settings" size={18} />
              {t("account.settings", "Settings")}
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
            {profile?.staff && (
              <button
                type="button"
                role="menuitem" tabIndex={-1}
                className={styles.item}
                disabled={opening}
                aria-busy={opening}
                onClick={() => void openPortal()}
              >
                <WorkspaceIcon name="settings" size={19} />
                <span>{t("account.admin_dashboard", "Admin dashboard")}</span>
              </button>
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
                <a
                  {...link("/policies/faq")}
                  className={styles.item}
                  data-first
                >
                  <WorkspaceIcon name="help" size={18} />
                  {t("menu.help", "Help Center")}
                </a>
                <a {...link("/support#ticketSubject")} className={styles.item}>
                  <WorkspaceIcon name="edit" size={18} />
                  {t("account.report_bug", "Report a bug")}
                </a>
                <a
                  {...link("/profile#keyboard")}
                  className={styles.item + " " + styles.desktop}
                >
                  <WorkspaceIcon name="list" size={18} />
                  {t("account.keyboard_shortcuts", "Keyboard shortcuts")}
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
                    {code === "auto" && <small>{autoName}</small>}
                    {pending === code ? (
                      <i className={styles.pending} aria-busy="true">
                        <Spinner size="xs" />
                      </i>
                    ) : preference === code ? (
                      <WorkspaceIcon name="check" size={18} />
                    ) : null}
                  </button>
                ))}
                {failed && (
                  <div role="alert" className={styles.error}>
                    <span>
                      {t(
                        "account.language_unavailable",
                        "Couldn’t load {name}.",
                      ).replace(
                        "{name}",
                        failed === "auto" ? autoName : LANGUAGE_NAMES[failed],
                      )}
                    </span>
                    <button
                      role="menuitem"
                      tabIndex={-1}
                      ref={retry}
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
