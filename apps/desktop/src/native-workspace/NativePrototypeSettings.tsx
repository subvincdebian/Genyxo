import orb from "../../../../docs/desktop/preview/orb.png";
import { useState, type ReactNode } from "react";
import { Icon, IconButton, Modal, type IconName } from "../p02/controls";
import type { Text } from "../p02/preferences";
import { ProjectPrivacy } from "./ProjectPrivacy";
import { WellbeingSettings } from "./WellbeingSettings";
import "./native-prototype-settings.css";

const categories = [
  ["account", "Account", "Аккаунт", "shield"],
  ["billing", "Billing", "Оплата", "file"],
  ["usage", "Usage", "Использование", "activity"],
  ["appearance", "Appearance", "Внешний вид", "spark"],
  ["genyxo", "Your Genyxo", "Ваш Genyxo", "chat"],
  ["capabilities", "Capabilities", "Возможности", "files"],
  ["notifications", "Notifications", "Уведомления", "activity"],
  ["privacy", "Privacy", "Конфиденциальность", "shield"],
  ["wellbeing", "Wellbeing", "Благополучие", "clock"],
  ["plugins", "Plugins", "Плагины", "plug"],
  ["code", "Code", "Код", "code"],
  ["desktop", "Desktop app", "Приложение", "settings"],
  ["performance", "Performance", "Производительность", "spark"],
] as const satisfies ReadonlyArray<readonly [string, string, string, IconName]>;

type Category = (typeof categories)[number][0];
const keywords: Partial<Record<Category, readonly string[]>> = {
  account: [
    "sign in",
    "sign out",
    "connection",
    "войти",
    "выйти",
    "подключение",
  ],
  billing: ["credits", "balance", "кредиты", "баланс"],
  usage: [
    "stats",
    "statistics",
    "credits",
    "requests",
    "статистика",
    "кредиты",
    "запросы",
  ],
  appearance: [
    "theme",
    "scale",
    "font",
    "width",
    "contrast",
    "тема",
    "масштаб",
    "шрифт",
    "ширина",
    "контраст",
  ],
  capabilities: [
    "account permissions",
    "local tools",
    "права аккаунта",
    "локальные инструменты",
  ],
  code: ["theme", "font", "code previews", "тема", "шрифт", "код"],
  desktop: ["language", "send", "язык", "отправка", "клавиши"],
  privacy: ["local files", "clear imported copies", "копии файлов", "очистить"],
  wellbeing: [
    "break reminders",
    "quiet hours",
    "focus",
    "перерыв",
    "тихие часы",
    "расписание",
  ],
};

export function NativePrototypeSettings({
  t,
  account,
  billing,
  usage,
  codeSettings,
  capabilities,
  appearance,
  preferences,
  close,
  closeLabel,
  initial = "account",
}: {
  t: Text;
  account: ReactNode;
  billing: ReactNode;
  usage: ReactNode;
  codeSettings: ReactNode;
  capabilities: ReactNode;
  appearance: ReactNode;
  preferences: ReactNode;
  close: () => void;
  closeLabel: string;
  initial?: Category;
}) {
  const [category, select] = useState<Category>(initial);
  const [filter, search] = useState("");
  const query = filter.trim().toLocaleLowerCase();
  const match = categories.filter(([key, en, ru]) =>
    [en, ru, ...(keywords[key] ?? [])].some((item) =>
      item.toLocaleLowerCase().includes(query),
    ),
  );
  const current = match.find(([key]) => key === category) ?? match[0];
  const title = t("Settings", "Настройки");

  return (
    <Modal title={title} close={close} closeLabel={closeLabel}>
      <div className="prototype-settings-layout">
        <aside className="prototype-settings-rail">
          <div className="prototype-settings-heading">
            <h2>{title}</h2>
            <IconButton icon="close" label={closeLabel} onClick={close} />
          </div>
          <input
            type="search"
            aria-label={t("Search settings", "Поиск по настройкам")}
            placeholder={t("Search settings", "Поиск по настройкам")}
            data-initial
            value={filter}
            onChange={(e) => search(e.currentTarget.value)}
          />
          <nav aria-label={t("Settings categories", "Разделы настроек")}>
            {match.map(([key, en, ru, icon]) => (
              <button
                key={key}
                type="button"
                data-category={key}
                aria-current={current?.[0] === key ? "page" : undefined}
                onClick={() => select(key)}
              >
                <Icon name={icon} />
                {t(en, ru)}
              </button>
            ))}
          </nav>
        </aside>
        <section
          className="prototype-settings-page"
          aria-label={current ? t(current[1], current[2]) : title}
        >
          {current ? (
            <>
              <h2 className="prototype-settings-page-title">
                {t(current[1], current[2])}
              </h2>
              {current[0] === "account" ? (
                account
              ) : current[0] === "billing" ? (
                billing
              ) : current[0] === "usage" ? (
                usage
              ) : current[0] === "appearance" ? (
                appearance
              ) : current[0] === "desktop" ? (
                preferences
              ) : current[0] === "wellbeing" ? (
                <WellbeingSettings t={t} />
              ) : current[0] === "privacy" ? (
                <ProjectPrivacy t={t} />
              ) : current[0] === "code" ? (
                codeSettings
              ) : current[0] === "capabilities" ? (
                capabilities
              ) : (
                <p className="muted">
                  {t(
                    "This section is not available in Desktop yet.",
                    "Этот раздел пока недоступен в Desktop.",
                  )}
                </p>
              )}
            </>
          ) : (
            <p role="status" className="muted">
              {t("No matching settings.", "Подходящих настроек нет.")}
            </p>
          )}
        </section>
      </div>
    </Modal>
  );
}

const themeChoices = [
  ["dark", "Dark", "Тёмная"],
  ["light", "Light", "Светлая"],
  ["system", "System", "Системная"],
] as const;

export function PrototypeThemeSamples({
  theme,
  change,
  t,
}: {
  theme: string;
  change: (theme: string) => void;
  t: Text;
}) {
  return (
    <div
      className="prototype-theme-samples"
      role="group"
      aria-label={t("Theme previews", "Предпросмотр темы")}
    >
      {themeChoices.map(([key, en, ru]) => (
        <button
          type="button"
          key={key}
          aria-pressed={theme === key}
          onClick={() => change(key)}
        >
          <span
            className="prototype-theme-sample"
            data-theme-sample={key}
            aria-hidden="true"
          >
            <img src={orb} alt="" width={32} height={32} />
            <span />
          </span>
          {t(en, ru)}
        </button>
      ))}
    </div>
  );
}
