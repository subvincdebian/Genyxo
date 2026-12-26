"use client";

import { useLayoutEffect, useRef, useState } from "react";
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
    const observer = new ResizeObserver(place);
    observer.observe(anchor);
    window.addEventListener("resize", place);
    return () => {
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
  for (const m of models) {
    if (
      m.mode !== mode ||
      ![m.label, m.provider, m.id].join(" ").toLowerCase().includes(q)
    )
      continue;
    const key = m.id === "auto" ? "" : m.provider;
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
                    <button
                      type="button"
                      disabled={!expanded}
                      className={styles.row}
                      key={model.id}
                      data-id={model.id}
                      aria-pressed={selected === model.id}
                      onClick={() => {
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
