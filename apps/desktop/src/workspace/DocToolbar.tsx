import type { ReactNode } from "react";
import type { DocState } from "./doc-commands";
import { usePreferences } from "./preferences-context";
import { Icon, IconButton, Menu, type IconName } from "./ui";

export type DocCommand =
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "code"
  | "link"
  | "table"
  | "image"
  | "formula"
  | "formula-line"
  | "rule"
  | "page"
  | `block:${DocState["block"]}`
  | `align:${DocState["align"]}`
  | `list:${"ul" | "ol" | "task"}`
  | `table:${"row-below" | "column-right" | "delete-row" | "delete-column" | "delete-table"}`;

export function DocToolbar({
  state,
  run,
}: {
  state: DocState;
  run: (command: DocCommand) => void;
}) {
  const { t } = usePreferences();
  const blocks: readonly (readonly [DocState["block"], string])[] = [
    ["p", t("Text", "Текст")],
    ["h1", t("Heading 1", "Заголовок 1")],
    ["h2", t("Heading 2", "Заголовок 2")],
    ["h3", t("Heading 3", "Заголовок 3")],
    ["blockquote", t("Quote", "Цитата")],
    ["pre", t("Code", "Код")],
  ];
  const block = blocks.find(([id]) => id === state.block)?.[1] ?? blocks[0][1];
  const aligns = [
    ["left", "alignLeft", t("Left", "Слева")],
    ["center", "alignCenter", t("Center", "По центру")],
    ["right", "alignRight", t("Right", "Справа")],
  ] as const satisfies readonly (readonly [
    DocState["align"],
    IconName,
    string,
  ])[];
  const mark = (
    command: DocCommand,
    icon: IconName,
    label: string,
    on: boolean,
  ): ReactNode => (
    <IconButton
      icon={icon}
      label={label}
      aria-pressed={on}
      onClick={() => run(command)}
    />
  );
  const item = (command: DocCommand, icon: IconName, label: string) => ({
    label,
    icon,
    onSelect: () => run(command),
  });
  return (
    <div
      className="gx-doc-tools"
      role="toolbar"
      aria-label={t("Formatting", "Форматирование")}
      onMouseDown={(event) => event.preventDefault()}
    >
      <Menu
        className="gx-doc-style"
        label={`${t("Text style", "Стиль текста")}: ${block}`}
        trigger={
          <>
            <span>{block}</span>
            <Icon name="down" />
          </>
        }
        items={blocks.map(([id, label]) => ({
          label,
          checked: id === state.block,
          onSelect: () => run(`block:${id}`),
        }))}
      />
      <i />
      {mark("bold", "bold", t("Bold (Ctrl+B)", "Жирный (Ctrl+B)"), state.bold)}
      {mark(
        "italic",
        "italic",
        t("Italic (Ctrl+I)", "Курсив (Ctrl+I)"),
        state.italic,
      )}
      {mark(
        "underline",
        "underline",
        t("Underline (Ctrl+U)", "Подчёркнутый (Ctrl+U)"),
        state.underline,
      )}
      {mark("link", "link", t("Link (Ctrl+K)", "Ссылка (Ctrl+K)"), state.link)}
      <i />
      {mark(
        "list:ul",
        "bullets",
        t("Bulleted list", "Маркированный список"),
        state.list === "ul",
      )}
      {mark(
        "list:ol",
        "numbers",
        t("Numbered list", "Нумерованный список"),
        state.list === "ol",
      )}
      {mark(
        "list:task",
        "checks",
        t("Checklist", "Список дел"),
        state.list === "task",
      )}
      <Menu
        className="gx-icon-button"
        label={t("Alignment", "Выравнивание")}
        trigger={
          <Icon
            name={aligns.find(([id]) => id === state.align)?.[1] ?? "alignLeft"}
          />
        }
        items={aligns.map(([id, icon, label]) => ({
          label,
          icon,
          checked: id === state.align,
          onSelect: () => run(`align:${id}`),
        }))}
      />
      <i />
      {state.table && (
        <Menu
          className="gx-icon-button is-on"
          label={t("Edit table", "Изменить таблицу")}
          trigger={<Icon name="table" />}
          items={[
            item("table:row-below", "plus", t("Row below", "Строка ниже")),
            item(
              "table:column-right",
              "plus",
              t("Column to the right", "Колонка справа"),
            ),
            "-",
            item(
              "table:delete-row",
              "minus",
              t("Delete row", "Удалить строку"),
            ),
            item(
              "table:delete-column",
              "minus",
              t("Delete column", "Удалить колонку"),
            ),
            {
              ...item(
                "table:delete-table",
                "trash",
                t("Delete table", "Удалить таблицу"),
              ),
              danger: true,
            },
          ]}
        />
      )}
      <Menu
        className="gx-icon-button"
        label={t("Insert", "Вставить")}
        trigger={<Icon name="plus" />}
        items={[
          item("image", "image", t("Image", "Картинка")),
          item("table", "table", t("Table", "Таблица")),
          item(
            "formula-line",
            "formula",
            t("Formula on its own line", "Формула отдельной строкой"),
          ),
          item("formula", "formula", t("Formula in text", "Формула в тексте")),
          "-",
          item("strike", "strike", t("Strikethrough", "Зачёркнутый")),
          item("code", "code", t("Inline code", "Код в тексте")),
          "-",
          item("rule", "minus", t("Divider", "Разделитель")),
          item("page", "page", t("Page break", "Разрыв страницы")),
        ]}
      />
    </div>
  );
}
