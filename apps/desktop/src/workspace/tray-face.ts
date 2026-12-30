import { creditWord } from "./chat-work.ts";

export type TrayMoney = Readonly<{ spent: number; at: number }>;
export type TrayFace = Readonly<{
  here: boolean;
  words: readonly string[];
  facts: readonly string[];
  updated: number | null;
  tip: string;
  unread: boolean;
}>;
export const noFace: TrayFace = {
  here: false,
  words: [],
  facts: [],
  updated: null,
  tip: "",
  unread: false,
};

export const spentToday = (
  days: readonly Readonly<{ date: string; credits: number }>[],
  now = new Date(),
) =>
  days.find(({ date }) => date === now.toISOString().slice(0, 10))?.credits ??
  0;

export function trayFace({
  t,
  lang,
  locale,
  credits,
  money,
  busy,
  unread,
}: Readonly<{
  t: (en: string, ru: string) => string;
  lang: string;
  locale: string;
  credits: number | null;
  money: TrayMoney | null;
  busy: boolean;
  unread: boolean;
}>): TrayFace {
  const left = credits === null ? null : Math.floor(credits);
  const number = (value: number) =>
    value.toLocaleString(locale, { maximumFractionDigits: 1 });
  const balance =
    left === null ? "" : `${number(left)} ${creditWord(left, lang)}`;
  const facts = balance
    ? [
        t(`Balance: ${balance}`, `Баланс: ${balance}`),
        ...(money
          ? [
              t(
                `Spent today: ${number(money.spent)}`,
                `Потрачено сегодня: ${number(money.spent)}`,
              ),
            ]
          : []),
      ]
    : [];
  return {
    here: true,
    words: [
      t("Open Genyxo", "Открыть Genyxo"),
      t("New chat", "Новый чат"),
      t("Settings", "Настройки"),
      t("Quit Genyxo", "Выйти из Genyxo"),
      t("Quick question", "Быстрый вопрос"),
      t("Reset window position", "Вернуть окно на место"),
      t("Restart Genyxo", "Перезапустить Genyxo"),
      t("New Code task", "Новая задача Code"),
      t("Updated just now", "Обновлено только что"),
      t("Updated {0} min ago", "Обновлено {0} мин назад"),
      t("Updated {0} h ago", "Обновлено {0} ч назад"),
    ],
    facts,
    updated: facts.length && money ? money.at : null,
    tip: busy
      ? t("Genyxo is answering", "Genyxo отвечает")
      : balance && `Genyxo: ${balance}`,
    unread,
  };
}
