import { isRow, rows, text } from "../values.ts";
import { MAX_TAUGHT } from "./control.ts";

export type Note =
  | Readonly<{ what: "app"; name: string }>
  | Readonly<{
      what: "click";
      kind: string;
      name: string;
      right: boolean;
      double: boolean;
    }>
  | Readonly<{ what: "fill"; name: string; value: string; private: boolean }>
  | Readonly<{ what: "press"; keys: string }>;
export type Recorded = Readonly<{
  notes: readonly Note[];
  blind: boolean;
  full: boolean;
}>;
type Say = (en: string, ru: string) => string;

export function readNotes(value: unknown): readonly Note[] {
  return rows(value, (row) => {
    const name = text(row.name);
    switch (row.what) {
      case "app":
        return { what: "app", name };
      case "click":
        return {
          what: "click",
          kind: text(row.kind),
          name,
          right: row.right === true,
          double: row.double === true,
        };
      case "fill":
        return {
          what: "fill",
          name,
          value: text(row.value),
          private: row.private === true,
        };
      case "press":
        return { what: "press", keys: text(row.keys) };
      default:
        return null;
    }
  });
}

export function readRecorded(value: unknown): Recorded {
  const row = isRow(value) ? value : {};
  return {
    notes: readNotes(row.notes),
    blind: row.blind === true,
    full: row.full === true,
  };
}

export function programName(file: string): string {
  const name = file.replace(/\.exe$/i, "");
  const known: Readonly<Record<string, string>> = {
    msedge: "Edge",
    winword: "Word",
    powerpnt: "PowerPoint",
    explorer: "Explorer",
    "ms-teams": "Teams",
  };
  return (
    known[name.toLowerCase()] ??
    (/^[^a-z]+$|^[^A-Z]+$/.test(name)
      ? name.charAt(0).toUpperCase() + name.slice(1).toLowerCase()
      : name)
  );
}

export function describeNote(note: Note, t: Say): string {
  const put = (line: string, values: Readonly<Record<string, string>>) =>
    line.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
  switch (note.what) {
    case "app":
      return put(t("Open {name}", "Открыть {name}"), {
        name: programName(note.name),
      });
    case "press":
      return put(t("Press {keys}", "Нажать {keys}"), { keys: note.keys });
    case "click": {
      if (!note.name)
        return t(
          "Click an element without a name: describe it here",
          "Нажать на элемент без названия: опишите его здесь",
        );
      return put(
        note.right
          ? t("Right-click “{name}”", "Нажать правой кнопкой «{name}»")
          : note.double
            ? t("Double-click “{name}”", "Дважды нажать «{name}»")
            : t("Click “{name}”", "Нажать «{name}»"),
        { name: note.name },
      );
    }
    case "fill": {
      const { name, value } = note;
      if (note.private)
        return name
          ? put(
              t(
                "Wait until I fill in “{name}” myself",
                "Подождать, пока я сам заполню «{name}»",
              ),
              { name },
            )
          : t(
              "Wait until I fill in the private field myself",
              "Подождать, пока я сам заполню закрытое поле",
            );
      if (!value)
        return put(
          t("Change the text in “{name}”", "Изменить текст в «{name}»"),
          { name },
        );
      return put(
        name
          ? t("Write “{value}” in “{name}”", "Написать «{value}» в «{name}»")
          : t("Write “{value}”", "Написать «{value}»"),
        { name, value },
      );
    }
  }
}

export const taughtSteps = (notes: readonly Note[], t: Say) =>
  notes.map((note) => describeNote(note, t)).slice(0, MAX_TAUGHT);
