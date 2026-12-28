import { isMac } from "../workspace/platform.ts";

const macKeys: Readonly<Record<string, string>> = {
  "Ctrl+Y": "Ctrl+Shift+Z",
  "Ctrl+`": "Control+`",
  "Alt+←": "Ctrl+[",
  "Alt+→": "Ctrl+]",
  F11: "Control+Ctrl+F",
  F5: "Ctrl+R",
};
const item = <I extends string>(
  id: I,
  en: string,
  ru: string,
  key?: string,
) => ({ id, en, ru, key: (isMac && key && macKeys[key]) || key });
export const menuGroups = [
  {
    id: "file",
    en: "File",
    ru: "Файл",
    rows: [
      item("new-chat", "New Chat", "Новый чат", "Ctrl+N"),
      item(
        "new-code",
        "New Code Window",
        "Новое окно Code",
        "Alt+Ctrl+Shift+N",
      ),
      "-",
      item("new-project", "New Project…", "Новый проект…"),
      "-",
      item("open-file", "Open File…", "Открыть файл…", "Alt+Ctrl+Shift+O"),
      item("open-folder", "Open Folder…", "Открыть папку…", "Ctrl+Shift+O"),
      "-",
      item("settings", "Settings", "Настройки", "Ctrl+,"),
      "-",
      item("close-window", "Close Window", "Закрыть окно", "Ctrl+W"),
      "-",
      item("exit", "Exit", "Выход"),
    ],
  },
  {
    id: "edit",
    en: "Edit",
    ru: "Правка",
    rows: [
      item("undo", "Undo", "Отменить", "Ctrl+Z"),
      item("redo", "Redo", "Повторить", "Ctrl+Y"),
      "-",
      item("cut", "Cut", "Вырезать", "Ctrl+X"),
      item("copy", "Copy", "Копировать", "Ctrl+C"),
      item("paste", "Paste", "Вставить", "Ctrl+V"),
      item("delete", "Delete", "Удалить"),
      item("select-all", "Select All", "Выделить всё", "Ctrl+A"),
      "-",
      item("find", "Find…", "Найти…", "Ctrl+F"),
      item("find-next", "Find Next", "Найти далее", "F3"),
      item("find-prev", "Find Previous", "Найти ранее", "Shift+F3"),
      "-",
      item("find-files", "Find in Files…", "Найти в файлах…"),
    ],
  },
  {
    id: "view",
    en: "View",
    ru: "Вид",
    rows: [
      item("palette", "Command Palette…", "Палитра команд…", "Ctrl+K"),
      item("sidebar", "Sidebar", "Боковая панель", "Ctrl+B"),
      "-",
      item("activity", "Activity", "Активность", "Ctrl+Shift+A"),
      item("changes", "Changes", "Изменения", "Ctrl+Shift+G"),
      item("browser", "Browser", "Браузер", "Ctrl+Shift+B"),
      item("files", "Files", "Файлы", "Ctrl+Shift+F"),
      item("terminal", "Terminal", "Терминал", "Ctrl+`"),
      item("tasks", "Background Tasks", "Фоновые задачи"),
      item("side-chat", "Side Chat", "Боковой чат", "Ctrl+;"),
      item("close-pane", "Close Pane", "Закрыть панель", "Ctrl+\\"),
      "-",
      item("split", "Split View", "Разделить представление"),
      "-",
      item("zoom-reset", "Actual Size", "Фактический размер", "Ctrl+0"),
      item("zoom-in", "Zoom In", "Увеличить масштаб", "Ctrl++"),
      item("zoom-out", "Zoom Out", "Уменьшить масштаб", "Ctrl+-"),
      item(
        "caret",
        "Select Text with the Keyboard",
        "Выделять текст с клавиатуры",
      ),
      "-",
      item("fullscreen", "Full Screen", "Полноэкранный режим", "F11"),
      "-",
      item("reload", "Reload", "Обновить", "F5"),
    ],
  },
  {
    id: "go",
    en: "Go",
    ru: "Переход",
    rows: [
      item("back", "Back", "Назад", "Alt+←"),
      item("forward", "Forward", "Вперёд", "Alt+→"),
      "-",
      item("genyxo", "Genyxo", "Genyxo"),
      item("code", "Code", "Code"),
      "-",
      item("prev-chat", "Previous Chat", "Предыдущий чат", "Ctrl+Shift+["),
      item("next-chat", "Next Chat", "Следующий чат", "Ctrl+Shift+]"),
      "-",
      item("search", "Search…", "Поиск…", "Ctrl+Shift+K"),
    ],
  },
  {
    id: "window",
    en: "Window",
    ru: "Окно",
    rows: [
      item("move", "Move to New Window", "Переместить в новое окно"),
      "-",
      item("main", "Main Window", "Главное окно"),
    ],
  },
  {
    id: "help",
    en: "Help",
    ru: "Справка",
    rows: [
      item("help", "Genyxo Help", "Справка Genyxo", "F1"),
      item("shortcuts", "Keyboard Shortcuts", "Сочетания клавиш", "Ctrl+/"),
      item("release-notes", "View Changelog", "История изменений"),
      "-",
      item("troubleshoot", "Troubleshooting", "Диагностика"),
      "-",
      item("support", "Get Support", "Получить поддержку"),
      item("feedback", "Send Feedback…", "Отправить отзыв…"),
      "-",
      item("policy", "Usage Policy", "Правила использования"),
      item("privacy", "Privacy Policy", "Конфиденциальность"),
      item("terms", "Terms of Service", "Условия использования"),
      "-",
      item("update", "Check for Updates…", "Проверить обновления…"),
      item("about", "About Genyxo", "О Genyxo"),
    ],
  },
] as const;
export type GroupKey = (typeof menuGroups)[number]["id"];
export type MenuRow = Exclude<(typeof menuGroups)[number]["rows"][number], "-">;
export type Command = MenuRow["id"];
export function allCommands() {
  const rows: MenuRow[] = [];
  for (const group of menuGroups)
    for (const row of group.rows) if (row !== "-") rows.push(row);
  return rows;
}
