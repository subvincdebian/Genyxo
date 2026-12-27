import type { Device } from "@/shared/lib/handoff";
import type { Language } from "@/shared/i18n";

type Copy = Readonly<{
  label: string;
  action: string;
  hide: string;
  untitled: string;
  now: string;
  draft: string;
  device: Readonly<Record<Device, string>>;
}>;

const computers = { windows: "Windows", mac: "Mac" };
export const handoffCopy: Readonly<Record<Language, Copy>> = {
  en: {
    label: "Continue the chat",
    action: "Continue",
    hide: "Hide",
    untitled: "New chat",
    now: "just now",
    draft: "Draft from {device}",
    device: { ...computers, browser: "another browser", phone: "the phone" },
  },
  uk: {
    label: "Продовжити чат",
    action: "Продовжити",
    hide: "Сховати",
    untitled: "Новий чат",
    now: "щойно",
    draft: "Чернетка: {device}",
    device: { ...computers, browser: "інший браузер", phone: "телефон" },
  },
  de: {
    label: "Chat fortsetzen",
    action: "Fortsetzen",
    hide: "Ausblenden",
    untitled: "Neuer Chat",
    now: "gerade eben",
    draft: "Entwurf: {device}",
    device: { ...computers, browser: "anderer Browser", phone: "Handy" },
  },
  es: {
    label: "Continuar el chat",
    action: "Continuar",
    hide: "Ocultar",
    untitled: "Nuevo chat",
    now: "ahora mismo",
    draft: "Borrador: {device}",
    device: { ...computers, browser: "otro navegador", phone: "teléfono" },
  },
  fr: {
    label: "Reprendre la discussion",
    action: "Reprendre",
    hide: "Masquer",
    untitled: "Nouvelle discussion",
    now: "à l’instant",
    draft: "Brouillon : {device}",
    device: { ...computers, browser: "autre navigateur", phone: "téléphone" },
  },
};

const units = [
  [86_400_000, "day"],
  [3_600_000, "hour"],
  [60_000, "minute"],
] as const;
export function whenOf(at: string, lang: Language) {
  const passed = Date.now() - Date.parse(at);
  const unit = units.find(([size]) => passed >= size);
  if (!unit) return handoffCopy[lang].now;
  return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(
    -Math.floor(passed / unit[0]),
    unit[1],
  );
}
