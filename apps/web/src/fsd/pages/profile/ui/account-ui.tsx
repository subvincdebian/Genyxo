"use client";
import { Bone, bones, SkeletonShell } from "@/shared/ui/Skeleton";
import { type ReactNode } from "react";
import { Avatar as SharedAvatar } from "@/shared/ui/Avatar";
import { WorkspaceIcon, WorkspaceTooltip } from "@/shared/ui/workspace";
import { useLanguage } from "@/shared/i18n";
import { AccountError } from "../model/account";
import styles from "./ProfilePage.module.css";

export function useAccountText() {
  const { t, lang } = useLanguage();
  return {
    text: (key: string, fallback: string) => t(`account.${key}`, fallback),
    lang,
  };
}
export function Section({
  title,
  description,
  children,
  action,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className={styles.section}>
      <div className={styles.sectionHeading}>
        <div>
          <h2 data-setting-label="">{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Row({
  title,
  description,
  children,
  icon,
  leading,
  id,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
  icon?: string;
  leading?: ReactNode;
  id?: string;
}) {
  return (
    <div id={id} className={styles.row} data-setting-row="">
      {leading && <span className={styles.rowIcon}>{leading}</span>}
      {icon && (
        <span className={styles.rowIcon}>
          <WorkspaceIcon name={icon} />
        </span>
      )}
      <div className={styles.rowLabel}>
        <span data-setting-label="">{title}</span>
        {description && <p>{description}</p>}
      </div>
      <div className={styles.rowControl}>{children}</div>
    </div>
  );
}
export function Action({
  children,
  onClick,
  primary = false,
  danger = false,
  disabled = false,
  type = "button",
  busy = false,
  label,
}: {
  children: ReactNode;
  onClick?: () => void;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  busy?: boolean;
  label?: string;
}) {
  const button = (
    <button
      type={type}
      className={`${styles.button} ${primary ? styles.primary : ""} ${danger ? styles.danger : ""}`}
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy}
      aria-label={label}
    >
      {busy && <span className={styles.spinner} aria-hidden="true" />}
      <span>{children}</span>
    </button>
  );
  return label ? (
    <WorkspaceTooltip label={label} side="bottom">
      {button}
    </WorkspaceTooltip>
  ) : (
    button
  );
}
export function State({
  loading,
  error,
  retry,
  empty,
  children,
}: {
  loading?: boolean;
  error?: Error | null;
  retry?: () => void;
  empty?: string;
  children?: ReactNode;
}) {
  const { text } = useAccountText();
  if (loading)
    return (
      <SkeletonShell label={text("loading", "Loading your account…")}>
        {bones(4, (index) => (
          <div className={styles.row} key={index}>
            <span style={{ display: "grid", flex: 1, gap: 9 }}>
              <Bone width={`${24 + index * 6}%`} height={14} />
              <Bone width={`${58 - index * 7}%`} height={11} />
            </span>
            <Bone width={84} height={32} radius={10} />
          </div>
        ))}
      </SkeletonShell>
    );
  if (error)
    return (
      <div className={styles.state} role="alert">
        <WorkspaceIcon name="info" />
        <strong>
          {error instanceof AccountError && error.status === 401
            ? text("signin_needed", "Sign in to manage your account")
            : text("load_error", "We couldn’t load this section")}
        </strong>
        <p>
          {error instanceof AccountError && error.status === 401
            ? text(
                "signin_description",
                "Your session may have expired. Sign in to continue.",
              )
            : text("retry_description", "Check your connection and try again.")}
        </p>
        {error instanceof AccountError && error.status === 401 ? (
          <a className={styles.button} href="/sign-in">
            {text("signin", "Sign in")}
          </a>
        ) : (
          <Action onClick={retry}>{text("retry", "Try again")}</Action>
        )}
      </div>
    );
  if (empty)
    return (
      <div className={styles.state}>
        <span className={styles.emptyIcon}>
          <WorkspaceIcon name="clock" size={24} />
        </span>
        <p>{empty}</p>
        {children}
      </div>
    );
  return children;
}
export { ProfileAvatar as Avatar };
function ProfileAvatar({
  name,
  src,
  large = false,
}: {
  name: string;
  src?: string;
  large?: boolean;
}) {
  return (
    <SharedAvatar
      name={name}
      src={src}
      size={large ? 80 : 36}
      className={large ? styles.avatarLarge : undefined}
    />
  );
}

// Consistent outline geometry and literal metaphors for settings navigation.
export function AccountNavIcon({ section }: { section: string }) {
  const paths: Record<string, ReactNode> = {
    general: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2.8 14 5l3-.4.6 3L20.4 9 19.5 12l.9 3-2.8 1.4-.6 3-3-.4-2 2.2-2-2.2-3 .4-.6-3L3.6 15l.9-3-.9-3 2.8-1.4.6-3 3 .4 2-2.2Z" />
      </>
    ),
    profile: (
      <>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="9" r="3" />
        <path d="M5.5 18c.7-3 3-4.5 6.5-4.5s5.8 1.5 6.5 4.5" />
      </>
    ),
    personalization: (
      <>
        <path d="M4 7h16M4 17h16" />
        <circle cx="9" cy="7" r="3" fill="var(--gx-bg)" />
        <circle cx="15" cy="17" r="3" fill="var(--gx-bg)" />
      </>
    ),
    appearance: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
      </>
    ),
    pets: (
      <>
        <circle cx="7" cy="9" r="2" />
        <circle cx="17" cy="9" r="2" />
        <circle cx="12" cy="5.5" r="2" />
        <path d="M7.5 17.5c0-2.5 2-5 4.5-5s4.5 2.5 4.5 5a2.5 2.5 0 0 1-2.5 2.5c-1 0-1.3-.5-2-.5s-1 .5-2 .5a2.5 2.5 0 0 1-2.5-2.5Z" />
      </>
    ),
    notifications: (
      <>
        <path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" />
        <path d="M10 20a2.2 2.2 0 0 0 4 0" />
      </>
    ),
    security: (
      <>
        <path d="m12 3 8 3v6c0 4-4.5 7.5-8 9-3.5-1.5-8-5-8-9V6l8-3Z" />
        <path d="m8.5 12 2.5 2.5 4.5-5" />
      </>
    ),
    billing: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="3" />
        <path d="M3 10h18M7 15h4" />
      </>
    ),
    voice: (
      <>
        <rect x="9" y="2" width="6" height="13" rx="3" />
        <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-3 0h6" />
      </>
    ),
    keyboard: (
      <>
        <rect x="2" y="5" width="20" height="14" rx="3" />
        <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M8 15h8" />
      </>
    ),
    archive: (
      <>
        <rect x="3" y="3" width="18" height="5" rx="1.5" />
        <path d="M5 8v13h14V8m-10 4h6" />
      </>
    ),
    abilities: (
      <path d="m13 2-8 12h6l-1 8 9-12h-6l1-8Z" />
    ),
    keys: (
      <>
        <circle cx="8" cy="15" r="4.5" />
        <path d="m11.3 11.7 8.2-8.2M16 7l3 3M13.5 9.5l2 2" />
      </>
    ),
    wellbeing: (
      <>
        <circle cx="12" cy="13" r="8" />
        <path d="M12 9v4l2.5 2M9 2h6" />
      </>
    ),
    data: (
      <>
        <ellipse cx="12" cy="6" rx="8" ry="3" />
        <path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
      </>
    ),
    usage: <path d="M4 3v17h17M8 15v-4m5 4V6m5 9V9" />,
    referrals: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 4v2" />
      </>
    ),
  };
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[section]}
    </svg>
  );
}
