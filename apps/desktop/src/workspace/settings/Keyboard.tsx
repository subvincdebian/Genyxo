import { useRef, useState } from "react";
import {
  bindingProblem,
  DEFAULT_INTERACTIONS,
  SHORTCUTS,
} from "@/shared/lib/interaction-settings";
import { allCommands } from "../../native-workspace/menu-items";
import { updateInteractions, useInteractions } from "../interactions";
import { changeOwn, useOwn } from "../own-settings";
import { usePreferences } from "../preferences-context";
import { saveFile } from "../save-file";
import { bindingsHere, fixedCommand, keyCaps } from "../shortcuts";
import {
  Icon,
  IconButton,
  Menu,
  Segments,
  SearchField,
  Switch,
  useFeedback,
} from "../ui";
import { KeyField } from "./KeyField";
import {
  conflictWith,
  isUsual,
  MAX_KEYS,
  packKeys,
  toShortcut,
  unpackKeys,
} from "./keys-data";
import { Section, Setting } from "./parts";
import { SyncNote } from "./SyncNote";

const names: Readonly<Record<string, readonly [string | null, string]>> = {
  focus: [null, "Перейти к полю сообщения"],
  send: [null, "Отправить сообщение"],
  backgroundSend: ["Send and start a new chat", "Отправить и начать новый чат"],
  effort: ["Choose a model", "Выбрать модель"],
  attach: [null, "Прикрепить файлы"],
  editLast: [
    "Bring back the last message to edit",
    "Вернуть последнее сообщение для правки",
  ],
  dictate: [null, "Диктовка"],
  voice: [null, "Голосовой чат"],
  stop: [null, "Остановить ответ"],
  regenerate: ["Answer again", "Ответить заново"],
  copyLast: [null, "Скопировать последний ответ"],
  copyCode: [null, "Скопировать последний код"],
  delete: [null, "Удалить чат"],
  search: [null, "Палитра команд"],
  new: [null, "Новый чат"],
  sidebar: [null, "Боковая панель"],
  settings: [null, "Настройки"],
  instructions: [null, "Инструкции для Genyxo"],
  help: ["All keyboard shortcuts", "Все сочетания клавиш"],
  prevChat: [null, "Предыдущий чат"],
  nextChat: [null, "Следующий чат"],
};
const groups: readonly (readonly [string, string, string])[] = [
  ["Message editor", "Message", "Сообщение"],
  ["Chat", "Chat", "Чат"],
  ["Application", "App", "Приложение"],
  ["Navigation", "Moving around", "Переходы"],
  ["Recent chats", "Recent chats", "Недавние чаты"],
];

const recommended = [
  "new",
  "search",
  "send",
  "stop",
  "dictate",
  "sidebar",
  "settings",
  "help",
];
type Show = "all" | "recommended" | "changed" | "off";

export function Keyboard() {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const { settings } = useInteractions();
  const own = useOwn();
  const { shortcuts } = settings;
  const [query, setQuery] = useState("");
  const [pressed, setPressed] = useState<string | null>(null);
  const [show, setShow] = useState<Show>("all");
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(
    null,
  );
  const input = useRef<HTMLInputElement>(null);
  const nameOf = (id: string) => {
    const recent = /^recent(\d)$/.exec(id)?.[1];
    if (recent) return t(`Recent chat ${recent}`, `Недавний чат ${recent}`);
    const title = SHORTCUTS.find((item) => item.id === id)?.title ?? id;
    return t(names[id]?.[0] ?? title, names[id]?.[1] ?? title);
  };
  const save = (id: string, keys: readonly string[], enabled = true) =>
    updateInteractions({
      shortcuts: { [id]: toShortcut(id, keys, enabled) },
    });
  const conflictOf = (id: string, binding: string) => {
    const other = conflictWith(shortcuts, id, binding);
    if (other) return nameOf(other);
    const command = fixedCommand(binding);
    if (!command) return null;
    if (command === "edit") return t("editing text", "правка текста");
    const row = allCommands().find((item) => item.id === command);
    return row ? t(row.en, row.ru) : t("another command", "другая команда");
  };
  const busy = (id: string, conflict: string) =>
    setProblem({
      id,
      text: t(`Already used: ${conflict}`, `Уже занято: ${conflict}`),
    });
  const record = (
    id: string,
    index: number,
    binding: string,
    event: KeyboardEvent,
  ) => {
    const wrong = bindingProblem(id, binding, event);
    const conflict = wrong ? null : conflictOf(id, binding);
    if (conflict) busy(id, conflict);
    else if (wrong)
      setProblem({
        id,
        text:
          wrong === "reserved"
            ? t(
                "This combination is reserved. Choose another",
                "Это сочетание занято системой. Выберите другое",
              )
            : t("Add Ctrl, Alt or Shift", "Добавьте Ctrl, Alt или Shift"),
      });
    else {
      setProblem(null);
      const keys = [...bindingsHere(id, shortcuts[id])];
      keys[index] = binding;
      save(id, keys);
      return true;
    }
    return false;
  };
  const enable = (id: string, enabled: boolean) => {
    const keys = bindingsHere(id, shortcuts[id]);
    const conflict = enabled
      ? keys.map((key) => conflictOf(id, key)).find(Boolean)
      : null;
    if (conflict) busy(id, conflict);
    else {
      setProblem(null);
      save(id, keys, enabled);
    }
  };
  const reset = (id: string) => {
    const usual = DEFAULT_INTERACTIONS.shortcuts[id];
    const conflict = bindingsHere(id, usual)
      .map((key) => conflictOf(id, key))
      .find(Boolean);
    if (conflict) busy(id, conflict);
    else {
      setProblem(null);
      updateInteractions({ shortcuts: { [id]: { ...usual, more: [] } } });
    }
  };
  const replace = (next: typeof shortcuts, text: string) => {
    const before = shortcuts;
    updateInteractions({ shortcuts: next });
    notify(text, {
      action: {
        label: t("Undo", "Отменить"),
        run: () => updateInteractions({ shortcuts: before }),
      },
    });
  };
  const usualAll = Object.fromEntries(
    Object.entries(DEFAULT_INTERACTIONS.shortcuts).map(([id, item]) => [
      id,
      { ...item, more: [] },
    ]),
  );
  const changed = SHORTCUTS.filter(({ id }) => !isUsual(id, shortcuts[id]));
  const fits: Readonly<Record<Show, (id: string) => boolean>> = {
    all: () => true,
    recommended: (id) => recommended.includes(id),
    changed: (id) => !isUsual(id, shortcuts[id]),
    off: (id) => !shortcuts[id].enabled,
  };
  const words = query.trim().toLowerCase();
  const found = SHORTCUTS.filter(({ id }) => {
    const keys = bindingsHere(id, shortcuts[id]);
    if (!fits[show](id)) return false;
    if (pressed) return keys.includes(pressed);
    return `${nameOf(id)} ${keys.map((key) => keyCaps(key).join("+")).join(" ")}`
      .toLowerCase()
      .includes(words);
  });
  const fixedName = pressed && !found.length ? conflictOf("", pressed) : null;
  const filter = t("Show", "Показать");
  const single = t("Single-key actions", "Действия одной клавишей");
  async function open(file: File) {
    try {
      if (file.size > 200_000) throw new Error("large");
      replace(
        { ...usualAll, ...unpackKeys(await file.text()) },
        t("Shortcuts are replaced", "Сочетания заменены"),
      );
    } catch {
      notify(
        t(
          "This is not a Genyxo shortcuts file.",
          "Это не файл сочетаний Genyxo.",
        ),
        { tone: "error" },
      );
    }
  }
  return (
    <>
      <div className="gx-set-actions gx-key-tools" data-setting="keys">
        <SearchField
          value={query}
          label={t("Find a shortcut", "Найти сочетание")}
          onChange={(value) => {
            setQuery(value);
            setPressed(null);
          }}
        />
        <KeySearch
          pressed={pressed}
          onPress={(binding) => {
            setQuery("");
            setPressed(binding);
          }}
        />
        <Menu
          className="gx-icon-button"
          label={t("Shortcut actions", "Действия с сочетаниями")}
          trigger={<Icon name="more" />}
          items={[
            {
              label: t("Save to a file", "Сохранить в файл"),
              icon: "download",
              onSelect: () => saveFile(packKeys(shortcuts), "genyxo-keys.json"),
            },
            {
              label: t("Open a file", "Открыть файл"),
              icon: "folder",
              onSelect: () => input.current?.click(),
            },
            "-",
            {
              label: t("Reset all", "Вернуть все"),
              icon: "undo",
              disabled: !changed.length,
              onSelect: () =>
                replace(
                  usualAll,
                  t("Usual shortcuts are back", "Обычные сочетания вернулись"),
                ),
            },
          ]}
        />
        <input
          ref={input}
          type="file"
          hidden
          accept="application/json,.json"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void open(file);
          }}
        />
      </div>
      <div className="gx-set-actions">
        <Segments
          label={filter}
          value={show}
          onChange={setShow}
          options={[
            { id: "all", label: t("All", "Все") },
            { id: "recommended", label: t("Main ones", "Основные") },
            {
              id: "changed",
              label: changed.length
                ? t(
                    `Changed: ${changed.length}`,
                    `Изменённые: ${changed.length}`,
                  )
                : t("Changed", "Изменённые"),
            },
            { id: "off", label: t("Turned off", "Выключенные") },
          ]}
        />
      </div>
      {groups.map(([group, en, ru]) => {
        const rows = found.filter((item) => item.group === group);
        return rows.length ? (
          <Section key={group} title={t(en, ru)}>
            {rows.map(({ id }) => {
              const { enabled } = shortcuts[id];
              const name = nameOf(id);
              const keys = bindingsHere(id, shortcuts[id]);
              return (
                <div
                  key={id}
                  className="gx-setting gx-key"
                  data-off={!enabled || undefined}
                >
                  <div>
                    <span>{name}</span>
                    {problem?.id === id && (
                      <small className="gx-field-error" role="alert">
                        {problem.text}
                      </small>
                    )}
                  </div>
                  <span className="gx-key-list">
                    {!isUsual(id, shortcuts[id]) && (
                      <IconButton
                        icon="undo"
                        label={t("Reset", "Сбросить")}
                        onClick={() => reset(id)}
                      />
                    )}
                    {keys.map((key, index) => (
                      <span key={key} className="gx-key-one">
                        <KeyField
                          label={name}
                          binding={key}
                          bare={id === "stop"}
                          onDone={() => setProblem(null)}
                          onRecord={(binding, event) =>
                            record(id, index, binding, event)
                          }
                        />
                        {keys.length > 1 && (
                          <IconButton
                            icon="close"
                            label={t(
                              `Remove ${keyCaps(key).join("+")}`,
                              `Убрать ${keyCaps(key).join("+")}`,
                            )}
                            onClick={() =>
                              save(
                                id,
                                keys.filter((item) => item !== key),
                                enabled,
                              )
                            }
                          />
                        )}
                      </span>
                    ))}
                    {keys.length < MAX_KEYS && enabled && (
                      <KeyField
                        label={name}
                        binding={null}
                        className="is-new"
                        onDone={() => setProblem(null)}
                        onRecord={(binding, event) =>
                          record(id, keys.length, binding, event)
                        }
                      />
                    )}
                    <Switch
                      label={name}
                      checked={enabled}
                      onChange={(value) => enable(id, value)}
                    />
                  </span>
                </div>
              );
            })}
          </Section>
        ) : null;
      })}
      {!found.length && (
        <p className="gx-set-empty">
          {fixedName
            ? t(
                `These keys belong to: ${fixedName}. They cannot be changed.`,
                `Эти клавиши занимает: ${fixedName}. Их нельзя изменить.`,
              )
            : pressed
              ? t("These keys are free", "Эти клавиши свободны")
              : t("Nothing found", "Ничего не найдено")}
        </p>
      )}
      <Section>
        <Setting
          id="single-keys"
          label={single}
          note={t(
            "Outside text fields: / message, N new chat, S sidebar, ? this list",
            "Вне полей ввода: / сообщение, N новый чат, S панель, ? этот список",
          )}
        >
          <Switch
            label={single}
            checked={own.single}
            onChange={(value) => changeOwn({ single: value })}
          />
        </Setting>
      </Section>
      <SyncNote />
    </>
  );
}

function KeySearch({
  pressed,
  onPress,
}: {
  pressed: string | null;
  onPress: (binding: string | null) => void;
}) {
  const { t } = usePreferences();
  const label = t("Find by pressing keys", "Найти по нажатию");
  return (
    <span className="gx-key-one">
      <KeyField
        label={label}
        binding={pressed}
        empty={label}
        className="is-search"
        onRecord={(binding) => {
          onPress(binding);
          return true;
        }}
      />
      {pressed && (
        <IconButton
          icon="close"
          label={t("Clear", "Очистить")}
          onClick={() => onPress(null)}
        />
      )}
    </span>
  );
}
