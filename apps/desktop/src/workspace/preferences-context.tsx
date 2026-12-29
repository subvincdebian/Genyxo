import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  present,
  readPreferences,
  savePreferences,
  type Appearance,
  type Lang,
  type SendKey,
  type Text,
} from "../p02/preferences";
import { Failure, readFailure } from "./contracts";
import { hasLanguage, loadLanguage, locales, translate } from "./languages";
import { onOwn } from "./own-settings";
import { ownKeyProblem } from "./own-keys";
import { systemText } from "./platform";
import { applyTheme, readTheme, saveTheme, type Theme } from "./theme";

type Stored = Readonly<{
  appearance: Appearance;
  lang: Lang;
  sendKey: SendKey;
  theme: Theme;
}>;
type Preferences = Stored &
  Readonly<{
    t: Text;
    locale: string;
    change: (patch: Partial<Stored>) => void;
    explain: (error: unknown) => string;
  }>;
const PreferencesContext = createContext<Preferences | null>(null);

function explainFailure(failure: Failure, t: Text): string {
  const own = ownKeyProblem(failure.detail, t);
  if (own) return own;
  switch (failure.code) {
    case "offline":
      return t(
        "No connection to Genyxo. Check the internet and try again.",
        "Нет связи с Genyxo. Проверьте интернет и повторите.",
      );
    case "signed-out":
      return t("Your sign-in has ended.", "Вход завершён. Войдите снова.");
    case "credits":
      return t(
        "Not enough credits for this request.",
        "Не хватает кредитов для этого запроса.",
      );
    case "forbidden":
      return t(
        "This action is not allowed.",
        failure.detail ?? "Это действие недоступно.",
      );
    case "outdated":
      return t(
        "The Genyxo server does not know this feature yet. It will work after the server is updated.",
        "Сервер Genyxo ещё не обновлён. Эта функция заработает после его обновления.",
      );
    case "missing":
      return t("This item no longer exists.", "Этого объекта больше нет.");
    case "conflict":
      return t(
        "The previous request is still being processed.",
        "Предыдущий запрос ещё выполняется.",
      );
    case "too-large":
      return t("The request is too large.", "Слишком большой объём данных.");
    case "busy":
      return t(
        "Too many requests. Wait a moment and try again.",
        "Слишком много запросов. Подождите немного и повторите.",
      );
    case "invalid":
      return (
        failure.detail ?? t("Check the entered data.", "Проверьте данные.")
      );
    case "interrupted":
      return t(
        "The connection was interrupted. The answer may already be saved.",
        "Связь прервалась. Ответ мог уже сохраниться.",
      );
    default:
      return t(
        "Genyxo could not complete the request.",
        "Genyxo не удалось выполнить запрос.",
      );
  }
}

const readStored = (): Stored => ({ ...readPreferences(), theme: readTheme() });

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState<Stored>(readStored);
  const [ready, setReady] = useState(() => hasLanguage(stored.lang));
  const { lang } = stored;
  useEffect(() => {
    if (hasLanguage(lang)) return;
    let current = true;
    void loadLanguage(lang)
      .catch(() => {})
      .then(() => {
        if (!current) return;
        setReady(true);
        setStored((now) => ({ ...now }));
      });
    return () => {
      current = false;
    };
  }, [lang]);
  useLayoutEffect(() => {
    present(stored.appearance);
    applyTheme(stored.theme, stored.appearance.theme);
    document.documentElement.lang = stored.lang;
    const system = matchMedia("(prefers-color-scheme: light)");
    const follow = () => applyTheme(stored.theme, stored.appearance.theme);
    system.addEventListener("change", follow);
    const leave = onOwn(follow);
    const timer = setInterval(follow, 30_000);
    return () => {
      system.removeEventListener("change", follow);
      leave();
      clearInterval(timer);
    };
  }, [stored]);
  useEffect(() => {
    savePreferences(stored.appearance, stored.lang, stored.sendKey);
    saveTheme(stored.theme);
  }, [stored]);
  useEffect(() => {
    const sync = () => setStored(readStored());
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const value = useMemo<Preferences>(() => {
    const t: Text = (en, ru) =>
      systemText(stored.lang === "ru" ? ru : translate(stored.lang, en), ru);
    return {
      ...stored,
      t,
      locale: locales[stored.lang],
      change: (patch) => {
        const apply = () => setStored((current) => ({ ...current, ...patch }));
        if (patch.lang && !hasLanguage(patch.lang))
          void loadLanguage(patch.lang).then(apply, () => {});
        else apply();
      },
      explain: (error) => explainFailure(readFailure(error), t),
    };
  }, [stored]);
  return (
    <PreferencesContext.Provider value={value}>
      {ready && children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): Preferences {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error("PreferencesProvider is missing");
  return value;
}
