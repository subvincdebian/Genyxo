import type { SiteLanguage } from "@/shared/config/site";
import de from "../../../../public/locales/de.json";
import en from "../../../../public/locales/en.json";
import es from "../../../../public/locales/es.json";
import fr from "../../../../public/locales/fr.json";
import uk from "../../../../public/locales/uk.json";

type Dictionary = Readonly<Record<string, unknown>>;
export type Translate = (
  key: string,
  values?: Readonly<Record<string, string | number>>,
) => string;

const DICTIONARIES: Readonly<Record<SiteLanguage, Dictionary>> = { en, uk, de, es, fr };
const CLIENT_SECTIONS = [
  "statusPage",
  "nav",
  "menu",
  "landing",
  "site",
  "pets",
  "products_title",
  "buy_now",
] as const;

function lookup(dictionary: Dictionary, key: string): string | undefined {
  let value: unknown = dictionary;
  for (const part of key.split(".")) {
    if (value === null || typeof value !== "object") return undefined;
    value = Reflect.get(value, part);
  }
  return typeof value === "string" ? value : undefined;
}

export function translator(language: SiteLanguage): Translate {
  return (key, values = {}) => {
    const text = lookup(DICTIONARIES[language], key) ?? lookup(en, key) ?? key;
    return text.replace(/\{(\w+)\}/g, (match, name: string) =>
      Object.hasOwn(values, name) ? String(values[name]) : match,
    );
  };
}

export function clientTranslations(language: SiteLanguage): Dictionary | undefined {
  if (language === "en") return undefined;
  const source = DICTIONARIES[language];
  return {
    ...Object.fromEntries(
      CLIENT_SECTIONS.flatMap((section) =>
        Object.hasOwn(source, section) ? [[section, source[section]]] : [],
      ),
    ),
    workspace: { credits: lookup(source, "workspace.credits") },
  };
}
