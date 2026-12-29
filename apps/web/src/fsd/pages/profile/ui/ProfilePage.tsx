"use client";
import { SafeImage } from "@/shared/ui/SafeImage";
import { useSettingsSidebar } from "../model/use-settings-sidebar";
import {
  revealSetting,
  searchSettings,
  type SearchHit,
} from "../model/settings-search";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  WorkspaceDialog,
  WorkspaceIcon,
  WorkspaceTooltip,
} from "@/shared/ui/workspace";
import { AvatarNavbar } from "@/entities/session";
import { signOut, useAccountResource, type Account } from "../model/account";
import { AccountOverview } from "./AccountOverview";
import { AccountGeneral } from "./AccountGeneral";
import { AccountNotifications } from "./AccountNotifications";
import { AccountPets } from "./AccountPets";
import { AccountAppearance, AccountPreferences } from "./AccountPreferences";
import { ArchivedChats, SignInHistory } from "./AccountCollections";
import { AccountAbilities, AgentSites } from "./AccountAbilities";
import {
  AboutData,
  AccountData,
  AccountFiles,
  AnswerRatings,
  DataExport,
  DeleteAccount,
  SharedChats,
} from "./AccountData";
import { AccountFeedback } from "./AccountFeedback";
import { SectionBoundary } from "./SectionBoundary";
import { MemoryFacts } from "./AccountMemory";
import { AccountUsage } from "./AccountUsage";
import { AccountWellbeing } from "./AccountWellbeing";
import { AccountVoice } from "./AccountVoice";
import { AccountKeyboard } from "./AccountKeyboard";
import { AccountKeys } from "./AccountKeys";
import { AccountSecurity } from "./AccountSecurity";
import { AccountBilling, AccountReferrals } from "./AccountActivity";
import { Action, AccountNavIcon, State, useAccountText } from "./account-ui";
import styles from "./ProfilePage.module.css";

/** App pages the settings page can hand off to (account menu and Back to chat). */
const EXTERNAL_PAGES = [
  "/",
  "/chat",
  "/#products",
  "/notifications",
  "/support",
] as const;

const sections = [
  {
    id: "general",
    icon: "settings",
    title: "General",
    description: "Language, typing and typography preferences.",
  },
  {
    id: "profile",
    icon: "user",
    title: "Profile",
    description: "Manage your personal details.",
  },
  {
    id: "personalization",
    icon: "sparkles",
    title: "Personalization",
    description: "A little more you in every conversation.",
  },
  {
    id: "abilities",
    icon: "sparkles",
    title: "Abilities",
    description: "What Genyxo may use to help you.",
  },
  {
    id: "keys",
    icon: "lock",
    title: "Your API keys",
    description: "Use models with your own account at a provider.",
  },
  {
    id: "pets",
    icon: "sparkles",
    title: "Pets",
    description: "A little companion for every page.",
  },
  {
    id: "appearance",
    icon: "settings",
    title: "Appearance",
    description: "Make Genyxo feel right at home on your screen.",
  },
  {
    id: "notifications",
    icon: "bell",
    title: "Notifications",
    description: "Choose what reaches you, and where.",
  },
  {
    id: "wellbeing",
    icon: "clock",
    title: "Time balance",
    description: "Breaks, quiet hours and your time in Genyxo.",
  },
  {
    id: "security",
    icon: "lock",
    title: "Security",
    description: "Keep your account and access in your hands.",
  },
  {
    id: "voice",
    icon: "mic",
    title: "Voice",
    description: "Your devices, your voice, your conversations.",
  },
  {
    id: "keyboard",
    icon: "keyboard",
    title: "Keyboard",
    description: "Make every action feel familiar.",
  },
  {
    id: "data",
    icon: "archive",
    title: "Data",
    description: "Everything you keep in Genyxo, under your control.",
  },
  {
    id: "archive",
    icon: "archive",
    title: "Archived chats",
    description: "Your conversations, kept for later.",
  },
  {
    id: "billing",
    icon: "wallet",
    title: "Credits & billing",
    description: "Your balance and every credit, accounted for.",
  },
  {
    id: "usage",
    icon: "chart",
    title: "Usage",
    description: "A clear view of how you use Genyxo.",
  },
  {
    id: "referrals",
    icon: "branch",
    title: "Referrals",
    description: "Share your discovery. Bring someone along.",
  },
] as const;
type SectionId = (typeof sections)[number]["id"];
type Place = Readonly<{ section: SectionId; view: string | null }>;
type View = Readonly<{ title: string; description: string }>;
const views: Readonly<Partial<Record<SectionId, Record<string, View>>>> = {
  personalization: {
    facts: {
      title: "Facts",
      description: "What Genyxo remembers about you and your projects.",
    },
  },
  abilities: {
    sites: {
      title: "Sites for the agent",
      description: "Which ones it may open.",
    },
  },
  security: {
    sessions: {
      title: "Active sessions",
      description:
        "Review your signed-in devices and end sessions you do not recognize.",
    },
    history: {
      title: "Security history",
      description: "Review when and where you signed in.",
    },
  },
  data: {
    shared: {
      title: "Shared chats",
      description: "Links that others can open.",
    },
    files: {
      title: "Files",
      description: "Everything uploaded and created in chats.",
    },
    ratings: {
      title: "Ratings",
      description: "Answers you marked as good or bad.",
    },
    export: {
      title: "Save my data",
      description: "One file with chats, projects and settings.",
    },
    about: { title: "Where data is kept", description: "" },
    delete: {
      title: "Delete the account",
      description: "With 14 days to change your mind.",
    },
  },
};
const viewKeys: Readonly<Record<string, readonly [string, string]>> = {
  facts: ["facts", "facts_help"],
  sites: ["sites", "sites_help"],
  sessions: ["active_sessions", "active_sessions_help"],
  history: ["security_history", "security_history_help"],
  shared: ["shared_chats", "shared_chats_help"],
  files: ["files", "files_help"],
  ratings: ["ratings", "ratings_help"],
  export: ["export_data", "export_data_help"],
  about: ["about_data", ""],
  delete: ["delete_account", "delete_account_help"],
};
const aliases: Readonly<Record<string, string>> = {
  language: "general",
  account: "profile",
  settings: "general",
  memory: "personalization/facts",
  memories: "personalization/facts",
  facts: "personalization/facts",
  instructions: "personalization",
  tools: "abilities",
  skills: "abilities",
  sites: "abilities/sites",
  "api-keys": "keys",
  api: "keys",
  pet: "pets",
  theme: "appearance",
  password: "security",
  sessions: "security/sessions",
  devices: "security/sessions",
  shortcuts: "keyboard",
  privacy: "data",
  export: "data/export",
  shared: "data/shared",
  files: "data/files",
  delete: "data/delete",
  credits: "billing",
  payment: "billing",
  payments: "billing",
  transactions: "billing",
  subscription: "billing",
  subscriptions: "billing",
  statistics: "usage",
  affiliate: "referrals",
  invite: "referrals",
};
const placeOf = (hash: string): Place => {
  const address = hash.replace(/^#/, "").toLowerCase();
  const [name, view = ""] = (
    Object.hasOwn(aliases, address) ? aliases[address] : address
  ).split("/");
  const section = sections.find((item) => item.id === name)?.id ?? "profile";
  return {
    section,
    view: Object.hasOwn(views[section] ?? {}, view) ? view : null,
  };
};
const hashOf = ({ section, view }: Place) =>
  `#${section}${view ? `/${view}` : ""}`;

export function ProfilePage() {
  const { text, lang } = useAccountText();
  const account = useAccountResource<Account>("profile");
  const [place, setPlace] = useState<Place>({
    section: "profile",
    view: null,
  });
  const { section: active, view } = place;
  const [search, setSearch] = useState("");
  const sheet = useRef<HTMLDialogElement>(null);
  const groups = [
    ["general", "profile", "personalization", "abilities", "pets"],
    ["appearance", "notifications", "wellbeing", "voice", "keyboard"],
    ["security", "data", "archive"],
    ["billing", "usage", "referrals"],
  ];
  const groupTitles = ({
    en: ["Personal", "Experience", "Privacy & security", "Credits & billing"],
    uk: ["Особисте", "Інтерфейс", "Конфіденційність і безпека", "Кредити й оплата"],
    de: ["Persönlich", "Bedienung", "Datenschutz und Sicherheit", "Credits und Zahlungen"],
    es: ["Personal", "Interfaz", "Privacidad y seguridad", "Créditos y pagos"],
    fr: ["Personnel", "Interface", "Confidentialité et sécurité", "Crédits et facturation"],
  } as Record<string, string[]>)[lang];
  useEffect(() => {
    const desktop = matchMedia("(min-width: 761px)");
    const dismiss = () => sheet.current?.close();
    desktop.addEventListener("change", dismiss);
    window.addEventListener("popstate", dismiss);
    return () => {
      desktop.removeEventListener("change", dismiss);
      window.removeEventListener("popstate", dismiss);
    };
  }, []);
  const [collapsed, setCollapsed] = useState(false);
  const sidebarSize = useSettingsSidebar(collapsed, setCollapsed);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const transition = useRef<Animation | null>(null);
  const revision = useRef(0);
  function openView(next: string | null) {
    if (saving) return;
    if (dirty) {
      setPending(next ? `${active}/${next}` : active);
      return;
    }
    const mine = ++revision.current;
    transition.current?.cancel();
    const target = { section: active, view: next };
    history.pushState(null, "", hashOf(target));
    const commit = () => {
      if (mine !== revision.current) return;
      setPlace(target);
      window.scrollTo({ top: 0, behavior: "instant" });
      requestAnimationFrame(() =>
        heading.current?.focus({ preventScroll: true }),
      );
    };
    const content = document.querySelector<HTMLElement>(
      "[data-settings-content]",
    );
    const motion = document.documentElement.dataset.gxMotion;
    const reduced =
      motion === "on" ||
      (motion !== "off" &&
        matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (!content || reduced) {
      commit();
      return;
    }
    transition.current = content.animate(
      [
        { opacity: 1, transform: "translateY(0)" },
        { opacity: 0, transform: "translateY(-4px)" },
      ],
      { duration: 120, easing: "ease-out" },
    );
    void transition.current.finished.then(commit).catch(() => {});
  }
  const heading = useRef<HTMLHeadingElement>(null);
  const revealTarget = useRef<SearchHit | null>(null);
  // A setting picked from search is revealed once its section has rendered.
  useEffect(() => {
    const hit = revealTarget.current;
    if (!hit || hit.section !== active || (hit.view ?? null) !== view) return;
    revealTarget.current = null;
    let attempts = 0;
    const tryReveal = async () => {
      if (await revealSetting(hit.title)) return;
      if (++attempts < 12) timer = setTimeout(() => void tryReveal(), 150);
    };
    let timer = setTimeout(() => void tryReveal(), 120);
    return () => clearTimeout(timer);
  }, [active, view]);
  useEffect(() => {
    const link = document.querySelector<HTMLElement>(
      '#settings-sections [aria-current="page"]',
    );
    const rail = link?.closest("aside");
    if (!link || !rail || rail.scrollHeight <= rail.clientHeight) return;
    const box = link.getBoundingClientRect();
    const frame = rail.getBoundingClientRect();
    if (box.bottom > frame.bottom)
      rail.scrollTop += box.bottom - frame.bottom + 12;
    else if (box.top < frame.top) rail.scrollTop -= frame.top - box.top + 12;
  }, [active]);
  const layout = useRef<HTMLDivElement>(null);
  // The collapsed rail slides to the window edge. Measure the real distance:
  // a 100vw estimate counts the scrollbar and pushes the rail past the edge.
  useEffect(() => {
    const element = layout.current;
    if (!element) return;
    const measure = () => {
      const edge =
        element.getBoundingClientRect().left +
        parseFloat(getComputedStyle(element).paddingLeft || "0");
      element.style.setProperty("--account-edge", `${Math.max(0, edge)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(document.documentElement);
    return () => observer.disconnect();
  }, []);
  const searchInput = useRef<HTMLInputElement>(null);
  const current = sections.find((item) => item.id === active)!;
  const inner = view ? views[active]?.[view] : undefined;
  const shown = view && inner ? { id: view, ...inner } : null;
  const labels = (id: string, fallback: string) => text(id, fallback);
  const shownTitle = shown
    ? text(viewKeys[shown.id][0], shown.title)
    : labels(current.id, current.title);
  useEffect(() => {
    const title = `${shownTitle} | Genyxo`;
    const apply = () => {
      if (document.title !== title) document.title = title;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [shownTitle]);
  useEffect(() => {
    queueMicrotask(() => {
      setPlace(placeOf(location.hash));
      setCollapsed(
        localStorage.getItem("genyxo.settings.sidebarCollapsed") === "true",
      );
    });
  }, []);
  useEffect(() => {
    const sync = () => {
      const next = placeOf(location.hash);
      const moved = hashOf(next) !== hashOf({ section: active, view });
      if (saving) {
        history.replaceState(null, "", hashOf({ section: active, view }));
        return;
      }
      if (dirty && moved) {
        setPending(hashOf(next).slice(1));
        history.replaceState(null, "", hashOf({ section: active, view }));
      } else if (moved) {
        revision.current++;
        transition.current?.cancel();
        setPlace(next);
      }
    };
    const unload = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener("hashchange", sync);
    window.addEventListener("beforeunload", unload);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("beforeunload", unload);
    };
  }, [active, view, dirty, saving]);
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCollapsed(false);
        localStorage.setItem("genyxo.settings.sidebarCollapsed", "false");
        if (matchMedia("(max-width: 760px)").matches) {
          sheet.current?.showModal();
          sheet.current?.querySelector("input")?.focus();
        } else requestAnimationFrame(() => searchInput.current?.focus());
      }
    };
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  }, []);
  function navigate(destination: string, discard = false) {
    if (saving) return;
    const next = placeOf(destination);
    if (
      destination !== "signout" &&
      !destination.startsWith("/") &&
      destination !== "language" &&
      next.section === active &&
      next.view === view
    )
      return;
    revision.current++;
    transition.current?.cancel();
    if (dirty && !discard) {
      setPending(destination);
      return;
    }
    setDirty(false);
    setPending(null);
    setSaved(false);
    if (destination === "signout") {
      signOut();
      return;
    }
    if (destination.startsWith("/")) {
      // Leaving settings goes only to known app pages; the assigned URL is the
      // allowlisted constant, never the string that came from the page.
      const page = EXTERNAL_PAGES.find((path) => path === destination);
      if (page) location.assign(page);
      return;
    }
    history.pushState(
      null,
      "",
      destination === "language" ? "#language" : hashOf(next),
    );
    setPlace(next);
    if (destination === "language") {
      document.dispatchEvent(new Event("genyxo:focus-language"));
      return;
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    requestAnimationFrame(() =>
      heading.current?.focus({ preventScroll: true }),
    );
  }
  const query = search.trim();
  const visible = sections.filter((item) =>
    labels(item.id, item.title)
      .toLocaleLowerCase(lang)
      .includes(query.toLocaleLowerCase(lang)),
  );
  const sectionTitle = (id: string) =>
    labels(id, sections.find((item) => item.id === id)?.title || id);
  const hits = query
    ? searchSettings(query, text, sectionTitle).filter(
        (hit) =>
          hit.title.toLocaleLowerCase(lang) !==
          sectionTitle(hit.section).toLocaleLowerCase(lang),
      )
    : [];
  function openSetting(hit: SearchHit) {
    revealTarget.current = hit;
    if (hit.section === active && (hit.view ?? null) === view) {
      revealTarget.current = null;
      void revealSetting(hit.title);
    } else navigate(hit.view ? `${hit.section}/${hit.view}` : hit.section);
  }
  return (
    <div className={`${styles.page} account-appearance-scope`}>
      <a
        href="#account-content"
        className={styles.skip}
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("account-content")?.focus();
        }}
      >
        {text("skip_content", "Skip to content")}
      </a>
      <header className={styles.topbar}>
        <div>
          <a
            href="/chat"
            className={styles.brand}
            onClick={(event) => {
              if (dirty) {
                event.preventDefault();
                navigate("/chat");
              }
            }}
          >
            <SafeImage src="/images/logo.svg" alt="" width="27" height="27" />
            <span>Genyxo</span>
          </a>
          <span className={styles.topDivider} />
          <span className={styles.topLabel}>
            {text("settings", "Settings")}
          </span>
          <a
            className={styles.backLink}
            href="/chat"
            onClick={(event) => {
              if (dirty) {
                event.preventDefault();
                navigate("/chat");
              }
            }}
          >
            <WorkspaceIcon name="arrow-left" size={17} />
            <span>{text("back_chat", "Back to chat")}</span>
          </a>
          {account.data && (
            <AvatarNavbar
              profile={account.data}
              disabled={saving}
              onNavigate={(url) =>
                navigate(url.startsWith("/profile#") ? url.split("#")[1] : url)
              }
              onSignOut={() => {
                if (dirty) navigate("signout");
                else signOut();
              }}
            />
          )}
        </div>
      </header>
      <div
        ref={layout}
        className={`${styles.layout} ${collapsed ? styles.layoutCollapsed : ""} ${sidebarSize.resizing ? styles.layoutResizing : ""}`}
        style={
          {
            "--account-sidebar-width": `${sidebarSize.width}px`,
          } as CSSProperties
        }
      >
        <div className={styles.sidebarFrame}>
          <aside
            className={styles.sidebar}
            aria-label={text("settings_navigation", "Settings navigation")}
          >
            <div className={styles.sidebarIntro}>
              <h2>{text("settings", "Settings")}</h2>
              <WorkspaceTooltip
                label={text(
                  collapsed ? "expand_sidebar" : "collapse_sidebar",
                  collapsed ? "Expand sidebar" : "Collapse sidebar",
                )}
                side="bottom"
              >
                <button
                  type="button"
                  className={styles.sidebarToggle}
                  aria-label={text(
                    collapsed ? "expand_sidebar" : "collapse_sidebar",
                    collapsed ? "Expand sidebar" : "Collapse sidebar",
                  )}
                  aria-expanded={!collapsed}
                  aria-controls="settings-sections"
                  onClick={() => {
                    setCollapsed(!collapsed);
                    localStorage.setItem(
                      "genyxo.settings.sidebarCollapsed",
                      String(!collapsed),
                    );
                  }}
                >
                  <WorkspaceIcon name="panel" size={20} />
                </button>
              </WorkspaceTooltip>
            </div>
            <label className={styles.search}>
              <WorkspaceIcon name="search" size={17} />
              <input
                ref={searchInput}
                type="search"
                placeholder={text("search_settings", "Search settings")}
                aria-label={text("search_settings", "Search settings")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && search) {
                    event.preventDefault();
                    setSearch("");
                  } else if (event.key === "Enter") {
                    event.preventDefault();
                    if (hits[0]) openSetting(hits[0]);
                    else if (visible[0]) navigate(visible[0].id);
                  } else if (event.key === "ArrowDown") {
                    event.preventDefault();
                    document
                      .querySelector<HTMLElement>("#settings-sections a")
                      ?.focus();
                  }
                }}
              />
            </label>
            <nav id="settings-sections" className={styles.navigation}>
              {query && visible.length > 0 && (
                <p className={styles.navGroup}>
                  {text("search_sections", "Sections")}
                </p>
              )}
              {visible.map((item, index) => (
                <div key={item.id}>
                  {!query && (index === 0 || item.id === "billing") && (
                    <p className={styles.navGroup}>
                      {text(
                        item.id === "billing"
                          ? "group_activity"
                          : "group_personal",
                        item.id === "billing"
                          ? "Account & activity"
                          : "Personal",
                      )}
                    </p>
                  )}
                  <WorkspaceTooltip
                    disabled={!collapsed}
                    label={labels(item.id, item.title)}
                  >
                    <a
                      href={`#${item.id}`}
                      aria-label={labels(item.id, item.title)}
                      data-group-break={item.id === "billing" ? "" : undefined}
                      aria-disabled={saving}
                      aria-current={active === item.id ? "page" : undefined}
                      onClick={(event) => {
                        event.preventDefault();
                        navigate(item.id);
                      }}
                    >
                      <AccountNavIcon section={item.id} />
                      <span>{labels(item.id, item.title)}</span>
                    </a>
                  </WorkspaceTooltip>
                </div>
              ))}
              {hits.length > 0 && (
                <p className={styles.navGroup}>
                  {text("search_results", "Settings")}
                </p>
              )}
              {hits.map((hit) => (
                <div key={`${hit.section}:${hit.view}:${hit.key}`}>
                  <a
                    href={`#${hit.section}${hit.view ? `/${hit.view}` : ""}`}
                    className={styles.searchHit}
                    onClick={(event) => {
                      event.preventDefault();
                      openSetting(hit);
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== "ArrowDown" && event.key !== "ArrowUp")
                        return;
                      event.preventDefault();
                      const links = Array.from(
                        document.querySelectorAll<HTMLElement>(
                          "#settings-sections a",
                        ),
                      );
                      const index = links.indexOf(event.currentTarget);
                      const next =
                        links[index + (event.key === "ArrowDown" ? 1 : -1)];
                      (next || searchInput.current)?.focus();
                    }}
                  >
                    <AccountNavIcon section={hit.section} />
                    <span>
                      <strong>{hit.title}</strong>
                      <small>{sectionTitle(hit.section)}</small>
                    </span>
                  </a>
                </div>
              ))}
              {!visible.length && !hits.length && (
                <p className={styles.hint}>
                  {text("no_settings", "No matching settings")}
                </p>
              )}
            </nav>
            <div className={styles.sidebarBottom}>
              <WorkspaceTooltip
                disabled={!collapsed}
                label={text("help_support", "Help & support")}
              >
                <a
                  className={styles.supportLink}
                  aria-label={text("help_support", "Help & support")}
                  href="/support"
                  onClick={(event) => {
                    if (dirty) {
                      event.preventDefault();
                      navigate("/support");
                    }
                  }}
                >
                  <WorkspaceIcon name="help" size={18} />
                  <span>{text("help_support", "Help & support")}</span>
                  <WorkspaceIcon name="external" size={14} />
                </a>
              </WorkspaceTooltip>
            </div>
          </aside>
          <div
            className={styles.sidebarResize}
            role="separator"
            aria-orientation="vertical"
            aria-label={text("resize_sidebar", "Resize settings sidebar")}
            aria-valuemin={64}
            aria-valuemax={360}
            aria-valuenow={collapsed ? 64 : sidebarSize.width}
            tabIndex={0}
            {...sidebarSize.resizeProps}
          />
        </div>
        <div className={styles.mobileNavigation}>
          <label htmlFor="account-section">
            {text("settings", "Settings")}
          </label>
          <button type="button" id="account-section" className={styles.sectionPicker} disabled={saving} aria-haspopup="dialog"
            onClick={() => {
              sheet.current?.showModal();
              sheet.current?.querySelector('[aria-current="page"]')?.scrollIntoView({block:"nearest"});
            }}>
            {sectionTitle(active)} <WorkspaceIcon name="chevron-down" size={16} />
          </button>
          <dialog ref={sheet} aria-label={text("settings","Settings")} className={styles.sectionSheet}
            onClose={() => setSearch("")}
            onClick={event => {
              if (event.target === event.currentTarget && event.clientY < event.currentTarget.getBoundingClientRect().top)
                event.currentTarget.close();
            }}>
            <div className={styles.sheetBar}>
              <strong>{text("settings","Settings")}</strong>
              <button type="button" aria-label={text("close","Close")} onClick={() => sheet.current?.close()}><WorkspaceIcon name="close" size={19}/></button>
            </div>
            <label className={styles.search}>
              <WorkspaceIcon name="search" size={17}/>
              <input type="search" value={search} placeholder={text("search_settings","Search settings")} aria-label={text("search_settings","Search settings")} onChange={e => setSearch(e.target.value)} />
            </label>
            <div className={styles.sheetList}>
              {groups.map((ids,i) => {
                const entries = visible.filter(item => ids.includes(item.id));
                return entries.length > 0 && <div key={ids[0]}>
                  <h3>{groupTitles?.[i] || sectionTitle(ids[0])}</h3>
                  {entries.map(item => <button key={item.id} type="button" aria-current={item.id === active ? "page" : undefined}
                    onClick={() => {sheet.current?.close();navigate(item.id);}}>
                    <AccountNavIcon section={item.id} />
                    <span>{sectionTitle(item.id)}</span>
                    {item.id === active && <WorkspaceIcon name="check" size={18}/>}
                  </button>)}
                </div>
              })}
              {hits.map(hit => <button key={hit.section + hit.title} type="button" onClick={() => {sheet.current?.close();openSetting(hit);}}>
                <AccountNavIcon section={hit.section}/><span>{hit.title}<small>{sectionTitle(hit.section)}</small></span></button>)}
              {!visible.length && !hits.length && <p>{text("no_results","No results found")}</p>}
            </div>
          </dialog>
        </div>
        <main id="account-content" className={styles.main} tabIndex={-1}>
          <div className={styles.pageHeading}>
            {shown && (
              <nav
                className={styles.sessionBack}
                aria-label={text("breadcrumbs", "Path")}
              >
                <Action onClick={() => openView(null)}>
                  <WorkspaceIcon name="arrow-left" size={17} />
                  {labels(current.id, current.title)}
                </Action>
              </nav>
            )}
            <h1 tabIndex={-1} ref={heading}>
              {shownTitle}
            </h1>
            <p>
              {shown
                ? shown.description &&
                  text(viewKeys[shown.id][1], shown.description)
                : text(`${current.id}_description`, current.description)}
            </p>
          </div>
          <div
            key={`${active}:${view}`}
            data-settings-content
            className={styles.content}
          >
            <State
              loading={account.loading}
              error={account.error}
              retry={account.refresh}
            >
              {account.data && (
                <AccountFeedback>
                  <SectionBoundary>
                  {active === "general" && <AccountGeneral />}
                  {active === "profile" && (
                    <AccountOverview
                      account={account.data}
                      navigate={navigate}
                      onUpdated={() => {
                        account.refresh();
                        setSaved(true);
                      }}
                    />
                  )}
                  {active === "personalization" &&
                    (view === "facts" ? (
                      <MemoryFacts />
                    ) : (
                      <AccountPreferences
                        onDirty={setDirty}
                        onBusy={setSaving}
                        open={openView}
                      />
                    ))}
                  {active === "pets" && <AccountPets />}
                  {active === "appearance" && <AccountAppearance />}
                  {active === "notifications" && <AccountNotifications />}
                  {active === "voice" && <AccountVoice />}
                  {active === "keyboard" && <AccountKeyboard />}
                  {active === "archive" && <ArchivedChats />}
                  {active === "abilities" &&
                    (view === "sites" ? (
                      <AgentSites />
                    ) : (
                      <AccountAbilities open={openView} />
                    ))}
                  {active === "keys" && <AccountKeys />}
                  {active === "wellbeing" && <AccountWellbeing />}
                  {active === "data" && !view && (
                    <AccountData open={openView} />
                  )}
                  {active === "data" && view === "shared" && <SharedChats />}
                  {active === "data" && view === "files" && <AccountFiles />}
                  {active === "data" && view === "ratings" && <AnswerRatings />}
                  {active === "data" && view === "export" && <DataExport />}
                  {active === "data" && view === "about" && <AboutData />}
                  {active === "data" && view === "delete" && (
                    <DeleteAccount account={account.data} open={openView} />
                  )}
                  {active === "security" && view === "history" && (
                    <SignInHistory />
                  )}
                  {active === "security" && view !== "history" && (
                    <AccountSecurity
                      account={account.data}
                      showSessions={view === "sessions"}
                      onSessionsChange={(value) =>
                        openView(value ? "sessions" : null)
                      }
                      onHistory={() => openView("history")}
                    />
                  )}
                  {active === "billing" && (
                    <AccountBilling account={account.data} />
                  )}
                  {active === "usage" && (
                    <AccountUsage account={account.data} />
                  )}
                  {active === "referrals" && <AccountReferrals />}
                  </SectionBoundary>
                </AccountFeedback>
              )}
            </State>
          </div>
          <footer className={styles.pageFooter}>
            <SafeImage src="/images/logo.svg" alt="" width="15" height="15" />
            <span>{text("footer", "Genyxo · Account settings")}</span>
          </footer>
        </main>
      </div>
      {saved && (
        <div role="status" className={styles.toast}>
          <WorkspaceIcon name="check" size={18} />
          {text("profile_saved", "Profile updated")}
          <button
            aria-label={text("dismiss", "Dismiss")}
            onClick={() => setSaved(false)}
          >
            <WorkspaceIcon name="close" size={16} />
          </button>
        </div>
      )}
      {pending && (
        <WorkspaceDialog
          title={text("discard_question", "Discard your unsaved changes?")}
          className={styles.dialog}
          onClose={() => setPending(null)}
        >
          <p className={styles.dialogDescription}>
            {text("discard_help", "Your preferences haven’t been saved yet.")}
          </p>
          <div className={styles.formFooter}>
            <Action onClick={() => setPending(null)}>
              {text("keep_editing", "Keep editing")}
            </Action>
            <Action danger onClick={() => navigate(pending, true)}>
              {text("discard", "Discard changes")}
            </Action>
          </div>
        </WorkspaceDialog>
      )}
    </div>
  );
}
