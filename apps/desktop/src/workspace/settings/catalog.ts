import type { SettingsTab } from "../app-context";
import type { IconName } from "../ui";
import { isMac } from "../platform.ts";

type Label = readonly [en: string, ru: string];
export type Entry = Readonly<{
  id: string;
  tab: SettingsTab;
  label: Label;
  words?: string;
  sub?: string;
}>;

export const groups: readonly Readonly<{
  label: Label;
  tabs: readonly Readonly<{ id: SettingsTab; label: Label; icon: IconName }>[];
}>[] = [
  {
    label: ["App", "Приложение"],
    tabs: [
      { id: "general", label: ["General", "Общие"], icon: "settings" },
      { id: "appearance", label: ["Appearance", "Внешний вид"], icon: "brush" },
      { id: "pets", label: ["Pet", "Питомец"], icon: "heart" },
      {
        id: "notifications",
        label: ["Notifications", "Уведомления"],
        icon: "bell",
      },
      { id: "voice", label: ["Voice and sound", "Голос и звук"], icon: "mic" },
      { id: "keyboard", label: ["Shortcuts", "Клавиши"], icon: "bolt" },
      {
        id: "desktop",
        label: isMac ? ["macOS", "macOS"] : ["Windows", "Windows"],
        icon: "window",
      },
      { id: "browser", label: ["Browser", "Браузер"], icon: "globe" },
    ],
  },
  {
    label: ["Genyxo", "Genyxo"],
    tabs: [
      {
        id: "personalization",
        label: ["Personalization", "Персонализация"],
        icon: "memory",
      },
      {
        id: "capabilities",
        label: ["Capabilities", "Возможности"],
        icon: "spark",
      },
      { id: "keys", label: ["API keys", "API-ключи"], icon: "key" },
      { id: "code", label: ["Code", "Код"], icon: "code" },
      {
        id: "wellbeing",
        label: ["Time balance", "Баланс времени"],
        icon: "clock",
      },
      {
        id: "archive",
        label: ["Archived chats", "Архив чатов"],
        icon: "archive",
      },
    ],
  },
  {
    label: ["Account", "Аккаунт"],
    tabs: [
      { id: "account", label: ["Profile", "Профиль"], icon: "person" },
      { id: "security", label: ["Security", "Безопасность"], icon: "shield" },
      { id: "data", label: ["Data", "Данные"], icon: "server" },
      {
        id: "billing",
        label: ["Balance and purchases", "Баланс и покупки"],
        icon: "star",
      },
      { id: "usage", label: ["Usage", "Использование"], icon: "activity" },
      { id: "referrals", label: ["Invitations", "Приглашения"], icon: "share" },
      { id: "about", label: ["About", "О приложении"], icon: "info" },
    ],
  },
];
export const tabs = groups.flatMap((group) => group.tabs);

export const subs: readonly Readonly<{
  id: string;
  tab: SettingsTab;
  label: Label;
}>[] = [
  { id: "storage", tab: "desktop", label: ["Disk space", "Место на диске"] },
  { id: "facts", tab: "personalization", label: ["Facts", "Факты"] },
  {
    id: "disk-files",
    tab: "capabilities",
    label: ["Folders to search in", "Папки для поиска"],
  },
  {
    id: "sites",
    tab: "capabilities",
    label: ["Sites for the agent", "Сайты для агента"],
  },
  {
    id: "folders",
    tab: "code",
    label: ["Folders and rights", "Папки и права"],
  },
  { id: "copies", tab: "code", label: ["Separate copies", "Отдельные копии"] },
  { id: "shared", tab: "data", label: ["Shared chats", "Общие чаты"] },
  { id: "files", tab: "data", label: ["Files", "Файлы"] },
  { id: "ratings", tab: "data", label: ["Ratings", "Оценки"] },
  { id: "deleted", tab: "data", label: ["Recently deleted", "Недавно удалённые"] },
  {
    id: "export",
    tab: "data",
    label: ["Save my data", "Сохранить мои данные"],
  },
  {
    id: "about-data",
    tab: "data",
    label: ["Where data is kept", "Где хранятся данные"],
  },
  {
    id: "delete-account",
    tab: "data",
    label: ["Delete the account", "Удалить аккаунт"],
  },
];

const at = (
  tab: SettingsTab,
  ...list: readonly (readonly [string, string, string, string?, string?])[]
): readonly Entry[] =>
  list.map(([id, en, ru, words, sub]) => ({
    id,
    tab,
    label: [en, ru],
    words,
    sub,
  }));

export const entries: readonly Entry[] = [
  ...at("browser", [
    "chrome",
    "Work in Chrome and Edge",
    "Работа в Chrome и Edge",
    "extension расширение хром эдж side panel боковая панель",
  ]),
  ...at(
    "general",
    [
      "language",
      "Language",
      "Язык",
      "language english українська deutsch español français",
    ],
    [
      "size",
      "Interface size",
      "Размер интерфейса",
      "zoom text масштаб текст шрифт",
    ],
    ["width", "Message width", "Ширина сообщений"],
    ["motion", "Animations", "Анимации", "motion движение"],
    ["scroll", "Follow the answer", "Следить за ответом", "scroll прокрутка"],
    ["jump", "Go down after sending", "Прокручивать вниз после отправки"],
    ["popups", "Short messages", "Короткие сообщения", "toast"],
    [
      "transfer",
      "Move settings to another computer",
      "Перенести настройки на другой компьютер",
      "import export backup файл копия",
    ],
  ),
  ...at(
    "appearance",
    ["mode", "Mode", "Режим", "theme light dark system тема светлая тёмная"],
    [
      "preset",
      "Color theme",
      "Цветовая тема",
      "dracula nord github linear catppuccin gruvbox everforest ayu",
    ],
    ["accent", "Accent color", "Цвет акцента", "цвета"],
    ["background", "Background color", "Цвет фона"],
    ["foreground", "Text color", "Цвет текста"],
    [
      "share-theme",
      "Copy or paste a theme",
      "Скопировать или вставить тему",
      "import export импорт экспорт",
    ],
    [
      "separate",
      "Separate colors for light and dark",
      "Отдельные цвета для светлой и тёмной",
    ],
    ["contrast", "Contrast", "Контраст"],
    ["ui-font", "Interface font", "Шрифт интерфейса", "font"],
    ["reply-font", "Answer font", "Шрифт ответов", "font"],
    ["own-themes", "Your themes", "Ваши темы", "save theme сохранить удалить"],
    [
      "schedule",
      "Theme by schedule",
      "Тема по расписанию",
      "night day ночь день",
    ],
    ["code-font", "Code font", "Шрифт кода", "jetbrains fira"],
    [
      "code-theme",
      "Code colors",
      "Цвета кода",
      "github one solarized dracula nord",
    ],
    ["code-size", "Code size", "Размер кода"],
    ["diff", "Code changes", "Изменения в коде", "diff markers маркеры"],
  ),
  ...at(
    "pets",
    [
      "pet-on",
      "Show the pet",
      "Показывать питомца",
      "nyx tangle mothy orbit axo",
    ],
    ["pet-size", "Pet size", "Размер питомца"],
    ["pet-who", "Choose your pet", "Выберите питомца"],
    [
      "pet-hands",
      "Computer control",
      "Управление компьютером",
      "mouse keyboard click мышь клавиатура нажимать",
    ],
    [
      "pet-talk",
      "Talk by holding keys",
      "Говорить, удерживая клавиши",
      "voice hotkey голос сочетание",
    ],
    ["pet-model", "Model for the pet", "Модель питомца"],
    [
      "pet-screen",
      "Screen pictures",
      "Снимки экрана",
      "screenshot скриншот окно",
    ],
  ),
  ...at(
    "notifications",
    ["notices", "What to notify about", "О чём сообщать", "push email почта"],
    ["notice-sound", "Notification sound", "Звук уведомления"],
    ["quiet-notices", "Quiet hours", "Тихие часы", "do not disturb"],
  ),
  ...at(
    "voice",
    ["microphone", "Microphone", "Микрофон"],
    ["microphone-volume", "Microphone volume", "Громкость микрофона"],
    ["speaker", "Speaker", "Динамик", "output наушники"],
    ["speaker-volume", "Voice volume", "Громкость голоса"],
    ["voice-name", "Voice", "Голос", "kore puck aoede"],
    ["voice-speed", "Speech speed", "Скорость речи"],
    ["call-language", "Voice chat language", "Язык голосового чата"],
    ["dictation", "Dictation", "Диктовка"],
  ),
  ...at(
    "keyboard",
    [
      "keys",
      "Keyboard shortcuts",
      "Сочетания клавиш",
      "send enter отправка hotkeys",
    ],
    ["single-keys", "Single-key actions", "Действия одной клавишей"],
  ),
  ...at(
    "desktop",
    [
      "autostart",
      "Start with Windows",
      "Запускать вместе с Windows",
      "автозапуск startup",
    ],
    ["tray", "Icon near the clock", "Значок возле часов", "tray трей"],
    ["quick", "Quick question", "Быстрый вопрос", "global глобальная"],
    [
      "selected-text",
      "Help with selected text",
      "Помощь с выделенным текстом",
      "translate rewrite перевод исправить",
    ],
    [
      "dictate-anywhere",
      "Dictate in any program",
      "Диктовать в любой программе",
      "voice голос",
    ],
    [
      "awake",
      "Keep the computer awake",
      "Не давать компьютеру уснуть",
      "sleep сон",
    ],
    [
      "sharing",
      "Hide personal details",
      "Скрывать личные данные",
      "screen sharing показ экрана private",
    ],
    ["downloads", "Folder for downloads", "Папка для загрузок"],
    [
      "storage-parts",
      "Disk space",
      "Место на диске",
      "cache кэш хранилище storage",
      "storage",
    ],
  ),
  ...at(
    "personalization",
    [
      "instructions",
      "Instructions for Genyxo",
      "Инструкции для Genyxo",
      "prompt",
    ],
    ["answers", "Answer language", "Язык ответов"],
    ["memory", "Memory", "Память", "facts факты"],
    ["sets", "Instruction sets", "Наборы инструкций", "work personal режимы"],
    [
      "documents",
      "Agent documents in the library",
      "Документы агента в библиотеке",
    ],
  ),
  ...at(
    "capabilities",
    ["default-model", "Model for new chats", "Модель для новых чатов"],
    [
      "suggestions",
      "Suggest what to ask next",
      "Предлагать, что спросить дальше",
    ],
    ["tool-web", "Internet search", "Поиск в интернете"],
    ["tool-recall", "Search in past chats", "Поиск в прошлых чатах"],
    ["tool-media", "Pictures and video", "Картинки и видео"],
    [
      "sites-mode",
      "Sites for the agent",
      "Сайты для агента",
      "block allow закрыть разрешить домен",
      "sites",
    ],
  ),
  ...at(
    "keys",
    [
      "key-openrouter",
      "OpenRouter key",
      "Ключ OpenRouter",
      "api byok token токен свой own",
    ],
    [
      "key-openai",
      "OpenAI key",
      "Ключ OpenAI",
      "api byok gpt chatgpt token токен свой own",
    ],
    [
      "key-anthropic",
      "Anthropic key",
      "Ключ Anthropic",
      "api byok claude token токен свой own",
    ],
    [
      "key-google",
      "Google Gemini key",
      "Ключ Google Gemini",
      "api byok token токен свой own",
    ],
  ),
  ...at(
    "code",
    [
      "folders",
      "Folders and rights",
      "Папки и права",
      "trusted доверенные permissions",
    ],
    ["copies", "Separate copies", "Отдельные копии", "worktree"],
    ["branch-prefix", "Start of branch names", "Начало имён веток", "prefix"],
    ["work-view", "How the agent’s steps look", "Как показывать шаги агента"],
    ["archive-old", "Archive old sessions", "Убирать старые сессии в архив"],
    ["phone", "Access from the phone", "Доступ с телефона", "remote"],
  ),
  ...at(
    "wellbeing",
    ["rest", "Break reminder", "Напоминание о перерыве", "отдых pause"],
    ["quiet-hours", "Quiet hours", "Тихие часы", "не беспокоить"],
    ["time-report", "Your time", "Ваше время", "report отчёт"],
  ),
  ...at("archive", [
    "archive",
    "Archived chats",
    "Архив чатов",
    "restore вернуть",
  ]),
  ...at(
    "account",
    ["photo", "Photo", "Фото", "avatar аватар"],
    ["name", "Name", "Имя"],
    ["email", "Email", "Почта"],
    [
      "sign-out",
      "Sign out on this device",
      "Выйти на этом устройстве",
      "logout",
    ],
  ),
  ...at(
    "security",
    ["password", "Password", "Пароль"],
    [
      "sessions",
      "Where you are signed in",
      "Где выполнен вход",
      "devices устройства сеансы",
    ],
    ["everywhere", "Sign out everywhere", "Выйти везде"],
    ["history", "Sign-in history", "История входов"],
  ),
  ...at(
    "data",
    ["shared", "Shared chats", "Общие чаты", "links ссылки"],
    ["files", "Files", "Файлы", "uploads загрузки"],
    ["ratings", "Ratings", "Оценки", "like лайк"],
    ["deleted", "Recently deleted", "Недавно удалённые", "trash restore корзина вернуть"],
    [
      "export",
      "Save my data",
      "Сохранить мои данные",
      "export выгрузка экспорт",
    ],
    [
      "handoff",
      "Continue on another device",
      "Продолжать на другом устройстве",
      "drafts sync handoff черновики синхронизация",
    ],
    [
      "about-data",
      "Where data is kept",
      "Где хранятся данные",
      "privacy конфиденциальность",
    ],
    [
      "delete-account",
      "Delete the account",
      "Удалить аккаунт",
      "remove стереть",
    ],
  ),
  ...at(
    "billing",
    ["balance", "Balance", "Баланс", "credits кредиты"],
    ["purchases", "Purchases and receipts", "Покупки и чеки", "invoice pdf"],
    ["transactions", "Transactions", "Операции"],
    ["low", "Low balance warning", "Предупреждать о низком балансе"],
  ),
  ...at("usage", [
    "usage",
    "Credits by day",
    "Кредиты по дням",
    "statistics статистика",
  ]),
  ...at("referrals", [
    "invite",
    "Invitation link",
    "Ссылка-приглашение",
    "referral реферал друзья",
  ]),
  ...at(
    "about",
    ["version", "Version", "Версия", "update обновление"],
    ["support", "Support", "Поддержка", "help помощь"],
  ),
];

export function findSections(
  query: string,
  say: (en: string, ru: string) => string = (en) => en,
) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return tabs.filter(({ label }) => {
    const names = [...label, say(...label)]
      .join(" ")
      .toLowerCase()
      .split(/\s+/);
    return words.every((word) => names.some((name) => name.startsWith(word)));
  });
}

export function findSettings(
  query: string,
  say: (en: string, ru: string) => string = (en) => en,
): readonly Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const namesOf = (label: Entry["label"]) =>
    [...label, say(...label)].map((name) => name.toLowerCase());
  const score = ({ label, words: extra = "", tab }: Entry) => {
    const names = namesOf(label);
    const name = names.join(" ");
    const page = tabs.find((item) => item.id === tab);
    const section = page ? namesOf(page.label).join(" ") : "";
    let total = 0;
    for (const word of words) {
      if (names.some((text) => text.startsWith(word))) total += 4;
      else if (name.includes(word)) total += 3;
      else if (extra.includes(word)) total += 2;
      else if (section.includes(word)) total += 1;
      else return 0;
    }
    return total;
  };
  return entries
    .map((entry) => ({ entry, value: score(entry) }))
    .filter(({ value }) => value > 0)
    .sort((left, right) => right.value - left.value)
    .slice(0, 12)
    .map(({ entry }) => entry);
}
