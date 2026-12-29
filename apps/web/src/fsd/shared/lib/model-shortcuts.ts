"use client";
import { useState, useSyncExternalStore } from "react";
import { tokenOwner } from "./interaction-settings";

export const shortcuts = {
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
  document.addEventListener("genyxo:session", update);
  window.addEventListener("storage", update);
  window.addEventListener("genyxo:models", update);
  return () => {
    document.removeEventListener("genyxo:session", update);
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

export function useModelShortcuts(preview = false) {
  const snapshot = useSyncExternalStore(watchShortcuts, readShortcuts, () => "");
  const { pins, recent } = parseShortcuts(preview ? "" : snapshot);
  const [localPins, setLocalPins] = useState<string[]>([]);
  const [localRecent, setLocalRecent] = useState<string[]>([]);
  const account = useSyncExternalStore(watchShortcuts, preferenceKey, () => "");
  const saved = account ? pins : localPins;
  const history = account ? recent : localRecent;
  function remember(id: string, pin: boolean) {
    if (preview || (!pin && id === "auto") || preferenceKey() !== account) return;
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
  return { saved, history, remember };
}
