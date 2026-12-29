"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { tokenOwner } from "@/shared/lib/interaction-settings";
import { useTopLayer } from "@/shared/lib/top-layer";
import {
  applyAppearance,
  defaultAppearance,
  readAppearance,
} from "@/shared/lib/appearance";
import { readAccountTheme, readWorkspaceTheme } from "@/shared/lib/theme";
import {
  CHAT_MODELS,
  getModelMeta,
  type ChatModelOption,
} from "@/shared/lib/model-catalog";
import { useLanguage } from "@/shared/i18n";
import { GenyxoIcon } from "./genyxo-icons";
import { SafeImage } from "./SafeImage";
import styles from "./ModelMenu.module.css";

const modes = ["chat", "image", "video"] as const;
const labels = {
  en: [
    "Chat",
    "Image",
    "Video",
    "Search models",
    "Best model for each message",
    "No models found",
  ],
  uk: [
    "Чат",
    "Зображення",
    "Відео",
    "Пошук моделей",
    "Найкраща модель для кожного повідомлення",
    "Моделей не знайдено",
  ],
  de: [
    "Chat",
    "Bild",
    "Video",
    "Modelle suchen",
    "Das beste Modell für jede Nachricht",
    "Keine Modelle gefunden",
  ],
  es: [
    "Chat",
    "Imagen",
    "Vídeo",
    "Buscar modelos",
    "El mejor modelo para cada mensaje",
    "Sin resultados",
  ],
  fr: [
    "Chat",
    "Image",
    "Vidéo",
    "Rechercher un modèle",
    "Le meilleur modèle pour chaque message",
    "Aucun modèle trouvé",
  ],
};

export function ModelMark({ model }: { model: ChatModelOption }) {
  return (
    <span
      aria-hidden="true"
      className={styles.mark}
      data-auto={model.id === "auto"}
    >
      {model.id === "auto" ? (
        <GenyxoIcon name="sparkles" size={17} />
      ) : (
        <SafeImage src={model.icon} alt="" width={18} height={18} />
      )}
    </span>
  );
}

const shortcuts = {
  en: ["Favorites", "Recent", "Favorite"],
  uk: ["Обрані", "Нещодавні", "До обраних"],
  es: ["Favoritos", "Recientes", "Favorito"],
  de: ["Favoriten", "Zuletzt verwendet", "Favorit"],
  fr: ["Favoris", "Récents", "Favori"],
};

function preferenceKey() {
  try {
    const owner = tokenOwner(localStorage.getItem("authToken") || "");
    return /^\d+$/.test(owner) ? "genyxo.models:" + owner : "";
  } catch { return ""; }
}

function readShortcuts() {
  try {
    const key = preferenceKey();
    return key ? localStorage.getItem(key) || "" : "";
  } catch { return ""; }
}
function watchShortcuts(update: () => void) {
  window.addEventListener("storage", update);
  window.addEventListener("genyxo:models", update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener("genyxo:models", update);
  };
}
function parseShortcuts(value: string) {
  try {
    const data = JSON.parse(value || "{}");
    const ids = (list: unknown): string[] =>
      Array.isArray(list) ? list.filter((id) => typeof id === "string") : [];
    return { pins: ids(data?.pins), recent: ids(data?.recent) };
  } catch { return { pins: [] as string[], recent: [] as string[] }; }
}

export function ModelMenu({
  open,
  selected,
  onSelect,
  onClose,
  models = CHAT_MODELS,
  videoUnavailable,
  preview = false,
}: {
  open: boolean;
  selected: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  models?: readonly ChatModelOption[];
  videoUnavailable?: string;
  preview?: boolean;
}) {
  const { lang } = useLanguage();
  const text = labels[lang as keyof typeof labels] ?? labels.en;
  const [favorites, recentTitle, favorite] = shortcuts[lang as keyof typeof shortcuts] ?? shortcuts.en;
  const snapshot = useSyncExternalStore(watchShortcuts, readShortcuts, () => "");
  const { pins, recent } = parseShortcuts(preview ? "" : snapshot);
  const [localPins, setLocalPins] = useState<string[]>([]);
  const [localRecent, setLocalRecent] = useState<string[]>([]);
  const account = useSyncExternalStore(watchShortcuts, preferenceKey, () => "");
  const saved = account ? pins : localPins;
  const history = account ? recent : localRecent;
  function remember(id: string, pin: boolean) {
    if (preview || id === "auto" || preferenceKey() !== account) return;
    const next = {
      pins: pin ? saved.includes(id) ? saved.filter(x => x !== id) : [id, ...saved] : saved,
      recent: pin ? history : [id, ...history.filter(x => x !== id)].slice(0, 4),
    };
    if (!account) {
      setLocalPins(next.pins);
      setLocalRecent(next.recent);
      return;
    }
    try {
      localStorage.setItem(account, JSON.stringify(next));
      window.dispatchEvent(new Event("genyxo:models"));
    } catch { /* Model selection works even with storage disabled. */ }
  }
  const [mode, setMode] = useState(getModelMeta(selected).mode);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const panel = useRef<HTMLDivElement>(null);
  useTopLayer(panel, open && !preview);
  useLayoutEffect(() => {
    const node = panel.current;
    if (!node || !open) return;
    if (preview) {
      const media = matchMedia("(prefers-color-scheme: light)");
      const paint = () => {
        const override = readWorkspaceTheme();
        const theme = override === "your" ? readAccountTheme() : override;
        const settings = readAppearance();
        applyAppearance(
          override === "your"
            ? settings
            : {
                ...settings,
                light: defaultAppearance.light,
                dark: defaultAppearance.dark,
              },
          node,
          theme === "light" || (theme === "system" && media.matches),
        );
      };
      paint();
      media.addEventListener("change", paint);
      window.addEventListener("storage", paint);
      document.addEventListener("genyxo:appearance", paint);
      return () => {
        media.removeEventListener("change", paint);
        window.removeEventListener("storage", paint);
        document.removeEventListener("genyxo:appearance", paint);
      };
    }
    const anchor = node.previousElementSibling!;
    const place = () => {
      const box = anchor.getBoundingClientRect();
      const top = box.bottom + 8;
      node.style.top = top + "px";
      node.style.left =
        (innerWidth <= 700
          ? 12
          : Math.max(
              12,
              Math.min(box.left, innerWidth - node.offsetWidth - 12),
            )) + "px";
      node.style.maxHeight = "min(560px, calc(100dvh - " + (top + 12) + "px))";
    };
    place();
    const focusSearch = () => {
      if (anchor.matches(":focus-visible")) node.querySelector("input")?.focus({ preventScroll: true });
    };
    const frame = requestAnimationFrame(focusSearch);
    const observer = new ResizeObserver(place);
    observer.observe(anchor);
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [open, preview]);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setQuery("");
      setMode(getModelMeta(selected).mode);
      setCollapsed({});
    }
  }
  const q = query.trim().toLowerCase();
  const groups = new Map<string, ChatModelOption[]>();
  const priority = q ? [] : [...new Set([...saved, ...history])];
  const byId = new Map(models.map(m => [m.id, m]));
  const ordered = [
    ...models.filter(m => m.id === "auto"),
    ...priority.flatMap(id => byId.get(id) || []),
    ...models.filter(m => m.id !== "auto" && !priority.includes(m.id)),
  ];
  for (const m of ordered) {
    if (
      m.mode !== mode ||
      ![m.label, m.provider, m.id].join(" ").toLowerCase().includes(q)
    )
      continue;
    const key = m.id === "auto" ? "" : !q && saved.includes(m.id) ? favorites :
      !q && history.includes(m.id) ? recentTitle : m.provider;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(m);
  }
  const restore = () => {
    (panel.current?.previousElementSibling as HTMLElement | null)?.focus({
      preventScroll: true,
    });
  };
  return (
    <div
      ref={panel}
      popover={preview ? undefined : "manual"}
      className={styles.panel}
      data-preview={preview}
      data-open={open}
      inert={!open}
      role="dialog"
      aria-label={text[3]}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          e.preventDefault();
          onClose();
          restore();
          return;
        }
        if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
        const rows = Array.from(
          e.currentTarget.querySelectorAll<HTMLButtonElement>(
            "button[data-id]:not(:disabled)",
          ),
        );
        if (!rows.length) return;
        e.preventDefault();
        const index = rows.indexOf(e.target as HTMLButtonElement);
        rows[
          e.key === "ArrowDown"
            ? (index + 1) % rows.length
            : index <= 0
              ? rows.length - 1
              : index - 1
        ].focus();
      }}
    >
      <div className={styles.tabs}>
        {modes.map((value, i) => (
          <button
            type="button"
            key={value}
            data-mode={value}
            aria-pressed={value === mode}
            onClick={() => {
              setMode(value);
              setQuery("");
            }}
          >
            {text[i]}
          </button>
        ))}
      </div>
      <label className={styles.search}>
        <GenyxoIcon name="search" size={16} />
        <input
          type="search"
          placeholder={text[3]}
          aria-label={text[3]}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className={styles.list} key={mode + q + open}>
        {!groups.size && <p>{mode === "video" && videoUnavailable ? videoUnavailable : text[5]}</p>}
        {Array.from(groups, ([provider, items]) => {
          const key = mode + ":" + provider;
          const expanded = !!q || !collapsed[key];
          return (
            <div key={provider}>
              {provider &&
                (q ? (
                  <div className={styles.group}>{provider}</div>
                ) : (
                  <button
                    className={styles.group}
                    type="button"
                    data-provider={provider}
                    aria-expanded={expanded}
                    onClick={() =>
                      setCollapsed((old) => ({ ...old, [key]: expanded }))
                    }
                  >
                    {provider}
                    <GenyxoIcon name="chevron" size={15} />
                  </button>
                ))}
              <div className={styles.family} inert={!expanded}>
                <div>
                  {items.map((model) => (
                    <div key={model.id} className={styles.choice}>
                    <button
                      type="button"
                      disabled={!expanded}
                      className={styles.row}
                      data-id={model.id}
                      aria-pressed={selected === model.id}
                      onClick={() => {
                        remember(model.id, false);
                        onSelect(model.id);
                        restore();
                      }}
                    >
                      <ModelMark model={model} />
                      <span className={styles.name}>
                        {model.label}
                        {model.id === "auto" && <small>{text[4]}</small>}
                      </span>
                      {model.credits && (
                        <span className={styles.price}>{model.credits} cr</span>
                      )}
                      {selected === model.id && (
                        <GenyxoIcon name="check" size={16} />
                      )}
                    </button>
                    {!preview && model.id !== "auto" && (
                      <button type="button" className={styles.favorite} disabled={!expanded}
                        aria-pressed={saved.includes(model.id)} aria-label={favorite + " · " + model.label}
                        onClick={() => {
                          remember(model.id, true);
                          requestAnimationFrame(() => {
                            const match = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>("button[data-id]") ?? []).find(row => row.dataset.id === model.id);
                            (match?.nextElementSibling as HTMLElement | null)?.focus({preventScroll:true});
                          });
                        }}>
                        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill={saved.includes(model.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
                          <path d="m12 3 2.85 5.8 6.4.92-4.63 4.51 1.1 6.37L12 17.6l-5.72 3 1.1-6.37-4.63-4.51 6.4-.92Z"/>
                        </svg>
                      </button>
                    )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
