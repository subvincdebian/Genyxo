import {
  createContext,
  useContext,
  useEffect,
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

type Stored = Readonly<{
  appearance: Appearance;
  lang: Lang;
  sendKey: SendKey;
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
      return (
        t(
          "Genyxo could not complete the request.",
          "Genyxo не удалось выполнить запрос.",
        )
      );
  }
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState<Stored>(readPreferences);
  useEffect(() => {
    present(stored.appearance);
    document.documentElement.lang = stored.lang;
    savePreferences(stored.appearance, stored.lang, stored.sendKey);
  }, [stored]);
  useEffect(() => {
    const sync = () => setStored(readPreferences());
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const value = useMemo<Preferences>(() => {
    const t: Text = (en, ru) => (stored.lang === "ru" ? ru : en);
    return {
      ...stored,
      t,
      locale: stored.lang === "ru" ? "ru-RU" : "en-US",
      change: (patch) => setStored((current) => ({ ...current, ...patch })),
      explain: (error) => explainFailure(readFailure(error), t),
    };
  }, [stored]);
  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): Preferences {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error("PreferencesProvider is missing");
  return value;
}
