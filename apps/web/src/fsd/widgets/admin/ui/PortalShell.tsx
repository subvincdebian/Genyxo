"use client";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useSelectedLayoutSegments } from "next/navigation";
import { signOutSession } from "@/entities/session";
import {
  Button,
  StaffProvider,
  useStaff,
  useWords,
  type StaffRole,
} from "@/features/admin";
import {
  LANGUAGE_NAMES,
  LANGUAGES,
  useLanguage,
} from "@/shared/i18n";
import { readAccountTheme, setAccountTheme, type Theme } from "@/shared/lib/theme";
import { useFocusTrap } from "@/shared/lib/use-focus-trap";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { Select } from "@/shared/ui/Select";
import { Bone, bones, SkeletonShell } from "@/shared/ui/Skeleton";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { GlobalSearch } from "./GlobalSearch";
import { Failed } from "./States";
import { SecondStepGate } from "./SecondStepGate";
import styles from "./portal.module.css";

const SECTIONS: readonly {
  group: string;
  items: readonly {
    name: string;
    icon: string;
    needs: string;
    or?: string;
  }[];
}[] = [
  {
    group: "group_numbers",
    items: [
      { name: "overview", icon: "chart", needs: "metrics.read" },
      { name: "growth", icon: "user", needs: "metrics.read" },
      { name: "revenue", icon: "wallet", needs: "revenue.read" },
      { name: "prices", icon: "gem", needs: "prices.read" },
      { name: "ai", icon: "sparkles", needs: "metrics.read" },
      { name: "board", icon: "panel", needs: "board.read" },
    ],
  },
  {
    group: "group_work",
    items: [
      {
        name: "users",
        icon: "user",
        needs: "users.read",
        or: "users.contacts",
      },
      { name: "payments", icon: "file", needs: "payments.read" },
      { name: "support", icon: "chat", needs: "tickets.read" },
    ],
  },
  {
    group: "group_service",
    items: [
      { name: "team", icon: "lock", needs: "team.read" },
      { name: "audit", icon: "list", needs: "audit.read" },
      { name: "system", icon: "settings", needs: "system.read" },
      { name: "enterprise", icon: "folder", needs: "system.read" },
      { name: "billing", icon: "calendar", needs: "system.read" },
    ],
  },
];

export const mayOpen = (
  section: string,
  can: (permission: string) => boolean,
) =>
  SECTIONS.some(({ items }) =>
    items.some(
      ({ name, needs, or }) =>
        name === section && (can(needs) || (or !== undefined && can(or))),
    ),
  );

const HOME: Readonly<Record<StaffRole, string>> = {
  owner: "overview",
  admin: "overview",
  analyst: "overview",
  finance: "revenue",
  support: "support",
  investor: "board",
};

export const homeOf = (role: StaffRole) => HOME[role];

function subscribeTheme(change: () => void) {
  document.addEventListener("genyxo:theme", change);
  window.addEventListener("storage", change);
  return () => {
    document.removeEventListener("genyxo:theme", change);
    window.removeEventListener("storage", change);
  };
}

function Preferences() {
  const w = useWords();
  const { preference, lang, changeLanguage } = useLanguage();
  const theme = useSyncExternalStore<Theme>(
    subscribeTheme,
    readAccountTheme,
    () => "system",
  );
  return (
    <div className={styles.preferences}>
      <Select
        aria-label={w("language")}
        value={preference === "auto" ? lang : preference}
        onChange={(event) => void changeLanguage(event.target.value)}
      >
        {LANGUAGES.map((code) => (
          <option key={code} value={code}>
            {LANGUAGE_NAMES[code]}
          </option>
        ))}
      </Select>
      <SegmentedControl
        label={w("theme")}
        value={theme}
        options={(["system", "light", "dark"] as const).map((value) => ({
          value,
          label: w(`theme_${value}`),
        }))}
        onChange={(value) => setAccountTheme(value as Theme)}
      />
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const w = useWords();
  const { session, can, href } = useStaff();
  const current = useSelectedLayoutSegments().join("/").split("/")[0];
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLElement>(null);
  useFocusTrap(menu, open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const wide = matchMedia("(min-width: 1001px)");
    const close = () => setOpen(false);
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, [open]);
  const shown = SECTIONS.map(({ group, items }) => ({
    group,
    items: items.filter(({ name }) => mayOpen(name, can)),
  })).filter(({ items }) => items.length);
  const open_ = session.step === "open";
  return (
    <div className={styles.portal}>
      <a className={styles.skip} href="#portal-content">
        {w("skip")}
      </a>
      {open && (
        <div
          className={styles.shade}
          aria-hidden="true"
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        ref={menu}
        className={styles.side}
        data-open={open || undefined}
        id="portal-menu"
      >
        <div className={styles.brand}>
          <img src="/images/logo.svg" alt="" width={24} height={24} />
          <span>Genyxo</span>
          <small>{w("portal")}</small>
        </div>
        {open_ && (
          <nav aria-label={w("navigation")} className={styles.nav}>
            {shown.map(({ group, items }) => (
              <div key={group}>
                {shown.length > 1 && <p>{w(group)}</p>}
                {items.map(({ name, icon }) => (
                  <Link
                    key={name}
                    href={href(`/${name}`)}
                    prefetch={false}
                    aria-current={current === name ? "page" : undefined}
                    onClick={() => setOpen(false)}
                  >
                    <WorkspaceIcon name={icon} size={18} />
                    <span>{w(`nav_${name}`)}</span>
                  </Link>
                ))}
              </div>
            ))}
          </nav>
        )}
        <div className={styles.sideFoot}>
          <Preferences />
          <div className={styles.me}>
            <Link
              href={href("/account")}
              prefetch={false}
              onClick={() => setOpen(false)}
              aria-current={current === "account" ? "page" : undefined}
            >
              <strong>{session.name}</strong>
              <small>{w(`role_${session.role}`)}</small>
            </Link>
            <button
              type="button"
              className={styles.iconButton}
              aria-label={w("sign_out")}
              title={w("sign_out")}
              onClick={() => void signOutSession()}
            >
              <WorkspaceIcon name="logout" size={18} />
            </button>
          </div>
        </div>
      </aside>
      <div className={styles.main}>
        <div className={styles.top}>
          <button
            type="button"
            className={`${styles.iconButton} ${styles.menuButton}`}
            aria-label={w("menu")}
            aria-expanded={open}
            aria-controls="portal-menu"
            onClick={() => setOpen(true)}
          >
            <WorkspaceIcon name="menu" size={20} />
          </button>
          {open_ &&
            (can("users.read") ||
              can("payments.read") ||
              can("tickets.read")) && <GlobalSearch />}
        </div>
        <main id="portal-content" className={styles.content} tabIndex={-1}>
          {open_ ? children : <SecondStepGate />}
        </main>
      </div>
    </div>
  );
}

function Waiting() {
  const w = useWords();
  return (
    <div className={styles.portal}>
      <div className={styles.side} />
      <div className={styles.main}>
        <div className={styles.content}>
          <SkeletonShell label={w("loading")}>
            <div className={styles.waiting}>
              <Bone width={220} height={26} />
              {bones(4, (index) => (
                <Bone key={index} height={index ? 88 : 140} radius={16} />
              ))}
            </div>
          </SkeletonShell>
        </div>
      </div>
    </div>
  );
}

export function PortalShell({
  base,
  children,
}: {
  base: string;
  children: ReactNode;
}) {
  return (
    <StaffProvider
      base={base}
      waiting={<Waiting />}
      failed={(retry) => (
        <div className={styles.portal}>
          <main className={styles.content}>
            <Failed retry={retry} />
          </main>
        </div>
      )}
    >
      <Frame>{children}</Frame>
    </StaffProvider>
  );
}

export function SignOutButton() {
  const w = useWords();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      busy={busy}
      onClick={() => {
        setBusy(true);
        void signOutSession();
      }}
    >
      {w("sign_out")}
    </Button>
  );
}
