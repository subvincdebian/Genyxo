import type { BundledLanguage, Highlighter, ThemedToken } from "shiki";
import { findCodeTheme } from "@/shared/lib/code-themes";
import { personalSettings } from "@/shared/lib/personal-settings";

let loading: Promise<Highlighter> | null = null;

/** Shiki on its JavaScript engine: the site's CSP does not allow the WebAssembly one. */
function load() {
  loading ??= import("shiki")
    .then(({ createHighlighter, createJavaScriptRegexEngine }) =>
      createHighlighter({
        themes: [],
        langs: [],
        engine: createJavaScriptRegexEngine({ forgiving: true }),
      }),
    )
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

/** Code as coloured tokens for both themes; null for a language Shiki does not know. */
export async function highlight(code: string, language: string): Promise<ThemedToken[][] | null> {
  const highlighter = await load();
  const { bundledLanguages } = await import("shiki");
  if (!Object.hasOwn(bundledLanguages, language)) return null;
  const lang = language as BundledLanguage;
  const { light, dark } = findCodeTheme(personalSettings().codeTheme);
  await Promise.all([
    highlighter.loadLanguage(lang),
    highlighter.loadTheme(light, dark),
  ]);
  return highlighter.codeToTokens(code, {
    lang,
    themes: { light, dark },
    defaultColor: false,
  }).tokens;
}
