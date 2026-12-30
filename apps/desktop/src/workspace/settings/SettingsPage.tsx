import "./settings.css";
import "./records.css";
import { useEffect, useMemo, useRef, useState, type FC } from "react";
import { useWorkspace, type SettingsTab } from "../app-context";
import { usePreferences } from "../preferences-context";
import { calm } from "../theme";
import { Dialog, Icon, IconButton } from "../ui";
import { About } from "./About";
import { Account } from "./Account";
import { Appearance } from "./Appearance";
import { Archive } from "./Archive";
import { Billing, Referrals } from "./Billing";
import { BrowserSettings } from "./BrowserSettings";
import { Capabilities } from "./Capabilities";
import {
  entries,
  findSettings,
  groups,
  subs,
  tabs,
  type Entry,
} from "./catalog";
import { CodeSettings } from "./CodeSettings";
import { DataSettings } from "./Data";
import { DesktopApp } from "./DesktopApp";
import { General } from "./General";
import { Keyboard } from "./Keyboard";
import { Keys } from "./Keys";
import { Notifications } from "./Notifications";
import { Personalization } from "./Personalization";
import { Pets } from "./Pets";
import { PlaceContext, type Place } from "./place";
import { Security } from "./Security";
import { UsageTab } from "./Usage";
import { Voice } from "./Voice";
import { Wellbeing } from "./Wellbeing";
import { commandKey } from "../platform";

const pages: Readonly<Record<SettingsTab, FC>> = {
  general: General,
  appearance: Appearance,
  pets: Pets,
  personalization: Personalization,
  notifications: Notifications,
  voice: Voice,
  keyboard: Keyboard,
  desktop: DesktopApp,
  browser: BrowserSettings,
  code: CodeSettings,
  capabilities: Capabilities,
  keys: Keys,
  data: DataSettings,
  wellbeing: Wellbeing,
  account: Account,
  security: Security,
  archive: Archive,
  billing: Billing,
  usage: UsageTab,
  referrals: Referrals,
  about: About,
};

function useFound(target: Entry | null, onDone: () => void) {
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    if (!target) return;
    const panel = document.getElementById("gx-settings-panel");
    if (!panel) return;
    const show = () => {
      const row = panel.querySelector<HTMLElement>(
        `[data-setting="${target.id}"]`,
      );
      if (!row) return false;
      row.scrollIntoView({
        block: "center",
        behavior: calm() ? "instant" : "smooth",
      });
      row.dataset.found = "";
      setTimeout(() => delete row.dataset.found, 1_800);
      row
        .querySelector<HTMLElement>("button, select, input, textarea")
        ?.focus({ preventScroll: true });
      done.current();
      return true;
    };
    if (show()) return;
    const observer = new MutationObserver(() => {
      if (show()) observer.disconnect();
    });
    observer.observe(panel, { childList: true, subtree: true });
    const timer = setTimeout(() => {
      observer.disconnect();
      done.current();
    }, 6_000);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [target]);
}

export function SettingsDialog({ tab }: { tab: SettingsTab }) {
  const { t } = usePreferences();
  const { openSettings, settingsSpot } = useWorkspace();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(0);
  const [target, setTarget] = useState<Entry | null>(
    () =>
      entries.find(
        (entry) => entry.tab === tab && entry.id === settingsSpot?.id,
      ) ?? null,
  );
  const [sub, setSub] = useState<string | null>(settingsSpot?.sub ?? null);
  const [way, setWay] = useState<"in" | "out" | "over">("over");
  const search = useRef<HTMLInputElement>(null);
  const results = useMemo(() => findSettings(query, t), [query, t]);
  const current = tabs.find((item) => item.id === tab) ?? tabs[0];
  const Page = pages[tab];
  const title = t("Settings", "Настройки");
  const find = t("Search settings", "Поиск в настройках");
  useFound(target, () => setTarget(null));
  const place = useMemo<Place>(
    () => ({
      sub,
      open: (id) => {
        setWay("in");
        setSub(id);
      },
      back: () => {
        setWay("out");
        setSub(null);
      },
    }),
    [sub],
  );
  const inside = subs.find((item) => item.id === sub && item.tab === tab);
  function go(next: SettingsTab, nested: string | null = null) {
    setWay("over");
    setSub(nested);
    openSettings(next);
  }
  function open(entry: Entry | undefined) {
    if (!entry) return;
    setQuery("");
    setTarget(entry);
    go(entry.tab, entry.sub ?? null);
  }
  function step(by: number) {
    const index = tabs.findIndex((item) => item.id === tab);
    const next = tabs[(index + by + tabs.length) % tabs.length].id;
    go(next);
    document.getElementById(`gx-tab-${next}`)?.focus();
  }
  return (
    <Dialog
      bare
      title={title}
      className="is-settings"
      onClose={() => openSettings(null)}
    >
      {(close) => (
        <div
          className="gx-settings"
          onKeyDown={(event) => {
            if (commandKey(event) && event.code === "KeyF") {
              event.preventDefault();
              search.current?.select();
            } else if (event.altKey && event.code === "ArrowLeft" && inside) {
              event.preventDefault();
              place.back();
            }
          }}
        >
          <aside className="gx-settings-nav">
            <h2>{title}</h2>
            <label className="gx-search">
              <Icon name="search" />
              <input
                ref={search}
                type="search"
                data-autofocus
                value={query}
                placeholder={find}
                aria-label={find}
                maxLength={80}
                role="combobox"
                aria-expanded={Boolean(query.trim())}
                aria-controls="gx-settings-found"
                aria-activedescendant={
                  results[picked] && query.trim()
                    ? `gx-found-${results[picked].id}`
                    : undefined
                }
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPicked(0);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && query) {
                    event.preventDefault();
                    setQuery("");
                  } else if (event.key === "Enter") {
                    event.preventDefault();
                    open(results[picked]);
                  } else if (
                    /^Arrow(Up|Down)$/.test(event.key) &&
                    results.length
                  ) {
                    event.preventDefault();
                    const by = event.key === "ArrowDown" ? 1 : -1;
                    setPicked((picked + by + results.length) % results.length);
                  }
                }}
              />
            </label>
            {query.trim() ? (
              <div
                id="gx-settings-found"
                className="gx-settings-found"
                role="listbox"
                aria-label={find}
              >
                {results.map((entry, index) => {
                  const place = tabs.find((item) => item.id === entry.tab);
                  return (
                    <button
                      key={`${entry.tab}-${entry.id}`}
                      id={`gx-found-${entry.id}`}
                      type="button"
                      role="option"
                      aria-selected={index === picked}
                      tabIndex={-1}
                      onPointerMove={() => setPicked(index)}
                      onClick={() => open(entry)}
                    >
                      {t(...entry.label)}
                      <small>{place && t(...place.label)}</small>
                    </button>
                  );
                })}
                {!results.length && (
                  <p>{t("Nothing found", "Ничего не найдено")}</p>
                )}
              </div>
            ) : (
              <div
                className="gx-settings-tabs"
                role="tablist"
                aria-orientation="vertical"
                aria-label={title}
              >
                {groups.map((group) => (
                  <div key={group.label[0]} role="presentation">
                    <p aria-hidden="true">{t(...group.label)}</p>
                    {group.tabs.map((item) => (
                      <button
                        key={item.id}
                        id={`gx-tab-${item.id}`}
                        type="button"
                        role="tab"
                        aria-selected={item.id === tab}
                        aria-controls="gx-settings-panel"
                        tabIndex={item.id === tab ? 0 : -1}
                        onClick={() => go(item.id)}
                        onKeyDown={(event) => {
                          const by = /Down|Right/.test(event.key)
                            ? 1
                            : /Up|Left/.test(event.key)
                              ? -1
                              : 0;
                          if (!by || !event.key.startsWith("Arrow")) return;
                          event.preventDefault();
                          step(by);
                        }}
                      >
                        <Icon name={item.icon} />
                        {t(...item.label)}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </aside>
          <div className="gx-settings-main">
            <header>
              {inside ? (
                <nav aria-label={t("Path", "Путь")}>
                  <button type="button" onClick={place.back}>
                    <Icon name="back" />
                    {t(...current.label)}
                  </button>
                  <span aria-hidden="true">/</span>
                  <strong>{t(...inside.label)}</strong>
                </nav>
              ) : (
                <span />
              )}
              <IconButton
                icon="close"
                label={t("Close settings", "Закрыть настройки")}
                onClick={close}
              />
            </header>
            <div
              key={`${tab}-${sub}`}
              id="gx-settings-panel"
              className="gx-settings-panel"
              role="tabpanel"
              aria-labelledby={`gx-tab-${tab}`}
            >
              <div className="gx-settings-page" data-way={way}>
                <h1>{t(...(inside ?? current).label)}</h1>
                <PlaceContext value={place}>
                  <Page />
                </PlaceContext>
              </div>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
