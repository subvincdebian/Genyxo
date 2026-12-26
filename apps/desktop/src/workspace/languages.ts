import type { Lang } from "../p02/preferences";

export const languages: readonly Readonly<{ id: Lang; label: string }>[] = [
  { id: "en", label: "English" },
  { id: "uk", label: "Українська" },
  { id: "es", label: "Español" },
  { id: "de", label: "Deutsch" },
  { id: "fr", label: "Français" },
  { id: "ru", label: "Русский" },
];
export const locales: Readonly<Record<Lang, string>> = {
  ru: "ru-RU",
  en: "en-US",
  uk: "uk-UA",
  es: "es-ES",
  de: "de-DE",
  fr: "fr-FR",
};

type Words = Readonly<Record<string, string>>;
type Pattern = Readonly<{
  match: RegExp;
  order: readonly number[];
  to: string;
}>;
type Book = Readonly<{ words: Words; patterns: readonly Pattern[] }>;

const loaders: Readonly<
  Partial<Record<Lang, () => Promise<{ default: Words }>>>
> = {
  uk: () => import("./words/uk.json"),
  es: () => import("./words/es.json"),
  de: () => import("./words/de.json"),
  fr: () => import("./words/fr.json"),
};
const books = new Map<Lang, Book>();
const found = new Map<string, string>();
const LIMIT = 2_000;

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function makeBook(words: Words): Book {
  const patterns = Object.entries(words)
    .filter(([from]) => /\{\d+\}/.test(from))
    .map(([from, to]) => {
      const order: number[] = [];
      const parts = from.split(/\{(\d+)\}/).map((part, index) => {
        if (index % 2 === 0) return escape(part);
        order.push(Number(part));
        return "([\\s\\S]*?)";
      });
      return {
        match: new RegExp(`^${parts.join("")}$`),
        order,
        to,
        fixed: from.replace(/\{\d+\}/g, "").length,
      };
    })
    .sort((left, right) => right.fixed - left.fixed);
  return { words, patterns };
}
export function lookUp({ words, patterns }: Book, english: string): string {
  const exact = words[english];
  if (exact !== undefined) return exact;
  for (const { match, order, to } of patterns) {
    const parts = match.exec(english);
    if (!parts) continue;
    return to.replace(/\{(\d+)\}/g, (_, slot: string) => {
      const value = parts[order.indexOf(Number(slot)) + 1] ?? "";
      return words[value] ?? value;
    });
  }
  return english;
}

export async function loadLanguage(lang: Lang) {
  if (books.has(lang)) return;
  const words = await loaders[lang]?.();
  if (words) books.set(lang, makeBook(words.default));
}
export const hasLanguage = (lang: Lang) => !loaders[lang] || books.has(lang);

export function translate(lang: Lang, english: string): string {
  const book = books.get(lang);
  if (!book) return english;
  const key = `${lang}\n${english}`;
  const known = found.get(key);
  if (known !== undefined) return known;
  const value = lookUp(book, english);
  if (found.size > LIMIT) found.clear();
  found.set(key, value);
  return value;
}
