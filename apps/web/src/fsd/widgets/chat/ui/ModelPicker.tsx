"use client";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AUTO_CREDITS, CHAT_MODELS, MIXED_FAMILY, chatModelIcon, groupChatModels, type ChatModelGroup, type ChatModelOption } from "@/entities/chat-model";
import { isOwnModel, ownModelName, useOwnModels } from "@/entities/own-keys";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { shortcuts, useModelShortcuts } from "@/shared/lib/model-shortcuts";
import { AUTO_PREFERENCES, useAutoPreference } from "../model/model-choice";
import { saveAutoCredits, useAutoCredits } from "../model/auto-credits";

type Mode = ChatModelOption["mode"];
const MODES: readonly Mode[] = ["chat", "image", "video"];
const EXIT_MS = 170;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useChatModels() {
  const { t } = useLanguage();
  const own = useOwnModels();
  return useMemo(
    () => [
      ...CHAT_MODELS,
      ...own.map((model): ChatModelOption => ({
        id: model.id,
        label: model.label,
        provider: `${model.service} · ${t("account.own_key_badge", "your key")}`,
        icon: chatModelIcon(model.id),
        mode: "chat",
      })),
    ],
    [own, t],
  );
}

export function describeModel(models: readonly ChatModelOption[], id: string): ChatModelOption {
  return (
    models.find((model) => model.id === id) ?? {
      id,
      label: isOwnModel(id) ? ownModelName(id) : (id.split("/").pop() ?? id).replace(/:free$/, ""),
      provider: "",
      icon: chatModelIcon(id),
      mode: "chat",
    }
  );
}

function ModelGroup({ group, open, onToggle, children }: { group: ChatModelGroup; open: boolean; onToggle: () => void; children: ReactNode }) {
  const { t } = useLanguage();
  const list = useRef<HTMLUListElement>(null);
  const shown = useRef(open);
  const id = useId();
  useLayoutEffect(() => {
    const element = list.current;
    if (!element || shown.current === open) return;
    shown.current = open;
    const from = element.hidden ? 0 : element.getBoundingClientRect().height;
    element.getAnimations().forEach((animation) => animation.cancel());
    element.hidden = false;
    if (reducedMotion()) {
      element.hidden = !open;
      return;
    }
    const full = element.scrollHeight;
    element.classList.toggle("is-entering", open);
    const animation = element.animate(
      [
        { height: `${from}px`, opacity: full ? from / full : 0 },
        { height: open ? `${full}px` : "0px", opacity: open ? 1 : 0 },
      ],
      open ? { duration: 300, easing: "cubic-bezier(.22, 1, .36, 1)" } : { duration: 220, easing: "cubic-bezier(.4, 0, .2, 1)" },
    );
    animation.onfinish = () => {
      element.classList.remove("is-entering");
      element.hidden = !open;
    };
  }, [open]);
  useLayoutEffect(() => {
    if (list.current) list.current.hidden = !shown.current;
  }, []);
  return (
    <li className="model-provider">
      <button type="button" className="model-provider-heading" data-provider={group.name} aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <img src={group.icon} alt="" width={22} height={22} />
        <span>{group.name === MIXED_FAMILY ? t("chat.models.more", MIXED_FAMILY) : group.name}</span>
        <small>{group.models.length}</small>
        <i aria-hidden="true">
          <WorkspaceIcon name="chevron-down" size={14} />
        </i>
      </button>
      <ul ref={list} id={id} className="model-provider-options">
        {children}
      </ul>
    </li>
  );
}

function AutoRow({ active, onSelect }: { active: boolean; onSelect: () => void }) {
  const { t } = useLanguage();
  const [preference, setPreference] = useAutoPreference();
  const credits = useAutoCredits(active);
  const labels = {
    economy: [t("chat.models.cheaper", "Cheaper"), t("chat.models.cheaper_hint", "Prefer free and cheaper models")],
    balanced: [t("chat.models.balanced", "Balanced"), t("chat.models.balanced_hint", "Best value for each task")],
    quality: [t("chat.models.smarter", "Smarter"), t("chat.models.smarter_hint", "Strongest models, a little slower")],
  } as const;
  return (
    <li className={`model-auto-row${active ? " active" : ""}`} data-value="auto" onClick={onSelect}>
      <span className="model-auto-glyph">
        <img src={chatModelIcon("auto")} alt="" />
      </span>
      <button type="button" className="model-auto-copy" data-row aria-pressed={active}>
        <strong>{t("chat.models.auto", "Auto")}</strong>
        <small>{t("chat.models.auto_hint", "Best model for each message")}</small>
      </button>
      {active && (
        <span className="model-auto-prefs" role="group" aria-label={t("chat.models.auto_leans", "Auto leans toward")} data-active={preference}>
          {AUTO_PREFERENCES.map((value) => (
            <button
              key={value}
              type="button"
              data-auto-preference={value}
              aria-pressed={preference === value}
              title={labels[value][1]}
              onClick={(event) => {
                event.stopPropagation();
                setPreference(value);
              }}
            >
              {labels[value][0]}
            </button>
          ))}
        </span>
      )}
      {active && credits.ready && (
        <span className="model-auto-credits" onClick={(event) => event.stopPropagation()}>
          <span>
            {t("chat.models.credits", "Use credits")}
            <small>{t("chat.models.credits_hint", "Harder tasks only, up to {n} credits").replace("{n}", String(AUTO_CREDITS[preference]))}</small>
          </span>
          <button type="button" role="switch" aria-checked={credits.on} aria-label={t("chat.models.credits", "Use credits")} onClick={() => void saveAutoCredits(!credits.on)} />
        </span>
      )}
    </li>
  );
}

export function ModelPicker({ models, selected, onSelect, disabled }: { models: readonly ChatModelOption[]; selected: string; onSelect: (id: string) => void; disabled: boolean }) {
  const { t } = useLanguage();
  const active = describeModel(models, selected);
  const [state, setState] = useState<"closed" | "open" | "closing">("closed");
  const [mode, setMode] = useState<Mode>(active.mode);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(active.provider);
  const { lang } = useLanguage();
  const [pinned, latest] = shortcuts[lang];
  const { saved: favorites, history, remember } = useModelShortcuts();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const menuId = useId();
  const open = state === "open";
  const own = models.some((model) => isOwnModel(model.id));

  const show = () => {
    setMode(active.mode);
    setExpanded(favorites.some(id => models.some(model => model.id === id && model.mode === active.mode)) ? pinned : history.includes(active.id) ? latest : active.provider);
    setQuery("");
    setState("open");
  };
  const close = useCallback((refocus = false) => {
    setState((now) => (now === "open" ? "closing" : now));
    if (refocus) trigger.current?.focus();
  }, []);
  useEffect(() => {
    if (state !== "closing") return;
    const timer = window.setTimeout(() => setState("closed"), reducedMotion() ? 0 : EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [state]);
  useEffect(() => {
    if (!open) return;
    if (trigger.current?.matches(":focus-visible") || window.matchMedia("(pointer: fine)").matches) search.current?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, close]);

  useLayoutEffect(() => {
    const box = list.current;
    if (!open || !box) return;
    const row = box.querySelector<HTMLElement>("li.active[data-value]");
    if (row && row.offsetHeight) {
      const overflow = row.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
      if (overflow > 0) box.scrollTop += overflow + 6;
    }
  }, [open]);

  const term = query.trim().toLowerCase();
  const groups = useMemo(() => {
    const matches = models.filter((model) => model.id !== "auto" && model.mode === mode && (!term || (model.label + " " + model.provider + " " + model.id).toLowerCase().includes(term)));
    if (term) return groupChatModels(matches, favorites);
    const remaining = new Map(matches.map(model => [model.id, model]));
    const priority: ChatModelGroup[] = [];
    for (const [name, ids] of [[pinned, favorites], [latest, history]] as const) {
      const items = ids.flatMap(id => {
        const entry = remaining.get(id);
        remaining.delete(id);
        return entry ? [entry] : [];
      });
      if (items.length) priority.push({ name, models: items, icon: items[0].icon });
    }
    return [...priority, ...groupChatModels([...remaining.values()])];
  }, [models, mode, term, favorites, history, pinned, latest]);
  const auto = mode === "chat" && (!term || "auto smart".includes(term) || t("chat.models.auto", "Auto").toLowerCase().includes(term));

  const choose = (id: string) => {
    remember(id, false);
    onSelect(id);
    close(true);
  };
  const toggle = (name: string) => {
    if (term) return;
    const next = expanded === name ? "" : name;
    setExpanded(next);
    if (!next) return;
    window.setTimeout(() => {
      const box = list.current;
      const heading = [...(box?.querySelectorAll<HTMLElement>("[data-provider]") ?? [])].find((item) => item.dataset.provider === next);
      if (box && heading) box.scrollTo({ top: box.scrollTop + heading.getBoundingClientRect().top - box.getBoundingClientRect().top - 4, behavior: reducedMotion() ? "auto" : "smooth" });
    }, 60);
  };
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === "Enter" && event.target === search.current && term) {
      event.preventDefault();
      const first = groups[0]?.models[0]?.id ?? (auto ? "auto" : "");
      if (first) choose(first);
      return;
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const rows = [...(list.current?.querySelectorAll<HTMLElement>("[data-row], [data-provider]") ?? [])].filter((row) => (!term || row.hasAttribute("data-row")) && row.getClientRects().length);
    const at = rows.indexOf(document.activeElement as HTMLElement);
    if (at + step < 0) search.current?.focus();
    else rows[Math.min(rows.length - 1, at + step)]?.focus();
  };
  const onModeKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = MODES[(MODES.indexOf(mode) + step + MODES.length) % MODES.length];
    pickMode(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-mode="${next}"]`)?.focus();
  };
  const pickMode = (next: Mode) => {
    setMode(next);
    setQuery("");
    const first = models.find((model) => model.mode === next);
    setExpanded(first?.provider ?? "");
    if (next === active.mode) setExpanded(active.provider);
  };
  const modes = { chat: t("chat.models.chat", "Chat"), image: t("chat.models.image", "Image"), video: t("chat.models.video", "Video") };

  return (
    <div ref={root} className="model-select-wrapper model-selector" id="model-selector">
      <button
        ref={trigger}
        type="button"
        id="customModelSelect"
        className={`custom-select${open ? " open" : ""}`}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={state === "closed" ? undefined : menuId}
        aria-label={active.label}
        onClick={() => (open ? close() : show())}
      >
        <span className="current-model-name">
          <img aria-hidden="true" key={active.icon} className="model-option-icon" src={active.icon} alt="" width={22} height={22} />
          <span className="model-option-label">{active.id === "auto" ? t("chat.models.auto", "Auto") : active.label.startsWith("Gemini ") ? <><span className="model-prefix">Gemini </span>{active.label.slice(7)}</> : active.label}</span>
        </span>
        <span className="caret gx-caret">
          <WorkspaceIcon name="chevron-down" size={16} />
        </span>
      </button>
      {state !== "closed" && (
        <div id={menuId} role="dialog" aria-label={t("chat.models.title", "Choose a model")} className={`model-picker-menu show${state === "closing" ? " is-closing" : ""}`} onKeyDown={onMenuKey}>
          <div className="model-picker-tabs" data-active-mode={mode} role="tablist" aria-label={t("chat.models.modes", "What to create")} onKeyDown={onModeKey}>
            {MODES.map((item) => (
              <button key={item} type="button" data-mode={item} role="tab" aria-selected={mode === item} tabIndex={mode === item ? 0 : -1} onClick={() => pickMode(item)}>
                {modes[item]}
              </button>
            ))}
          </div>
          <input
            ref={search}
            className="model-picker-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("chat.models.search", "Search models")}
            aria-label={t("chat.models.search", "Search models")}
          />
          <ul ref={list} className="custom-options" aria-label={t("chat.models.list", "Models")}>
            {auto && <AutoRow active={selected === "auto"} onSelect={() => choose("auto")} />}
            {groups.map((group) => (
              <ModelGroup key={group.name} group={group} open={Boolean(term) || expanded === group.name} onToggle={() => toggle(group.name)}>
                {group.models.map((model) => {
                  const favorite = favorites.includes(model.id);
                  return (
                    <li key={model.id} data-value={model.id} className={selected === model.id ? "active" : undefined} onClick={() => choose(model.id)}>
                      <button type="button" className="model-choice" data-row aria-pressed={selected === model.id}>
                        <img className="model-option-icon" src={model.icon} alt="" width={20} height={20} />
                        <span className="model-option-label">{model.label}</span>
                        {selected === model.id && <WorkspaceIcon name="check" size={14} />}
                        {model.credits ? <small className="model-option-price">{t("chat.models.price", "{n} cr").replace("{n}", String(model.credits))}</small> : null}
                      </button>
                      <button
                        type="button"
                        className="model-favorite"
                        aria-pressed={favorite}
                        aria-label={(favorite ? t("chat.models.unfavorite", "Remove {name} from favorites") : t("chat.models.favorite", "Add {name} to favorites")).replace("{name}", model.label)}
                        onClick={(event) => {
                          event.stopPropagation();
                          remember(model.id, true);
                          setExpanded(!favorite ? pinned : history.includes(model.id) ? latest : model.provider);
                        }}
                      >
                        {favorite ? "★" : "☆"}
                      </button>
                    </li>
                  );
                })}
              </ModelGroup>
            ))}
            {!groups.length && !auto && (
              <li className="model-picker-empty" role="status">
                {mode === "video" && !term ? t("chat.models.video_soon", "Video models are coming soon") : t("chat.models.none", "No models found")}
              </li>
            )}
          </ul>
          {mode === "chat" && (
            <a className="model-own-key" href="/profile#keys">
              {own ? t("account.own_key_manage", "Manage your API keys") : t("account.own_key_use", "Use your own API key")}
            </a>
          )}
        </div>
      )}
      <select disabled={disabled} id="modelSelect" hidden value={selected} aria-hidden="true" tabIndex={-1} onChange={(event) => onSelect(event.target.value)}>
        {models.some((model) => model.id === selected) ? null : <option value={selected}>{active.label}</option>}
        {models.map((model) => (
          <option key={model.id} value={model.id}>
            {model.label}
          </option>
        ))}
      </select>
    </div>
  );
}
