import { useRef, useState } from "react";
import {
  changeOwn,
  MAX_THEMES,
  useOwn,
  type SavedTheme,
} from "../own-settings";
import { usePreferences } from "../preferences-context";
import { saveFile } from "../save-file";
import {
  copyableTheme,
  pastedTheme,
  readThemeValue,
  revealTheme,
  type Mode,
  type Tone,
} from "../theme";
import { Button, Icon, Menu, useFeedback } from "../ui";
import { Section } from "./parts";
import { TextDialog } from "./TextDialog";

export function OwnThemes({ tone, mode }: { tone: Tone; mode: Mode }) {
  const { t, theme, change } = usePreferences();
  const { notify } = useFeedback();
  const { themes } = useOwn();
  const [naming, setNaming] = useState<SavedTheme | "new" | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const now = JSON.stringify(theme);
  const title = t("Your themes", "Ваши темы");
  const full = themes.length >= MAX_THEMES;
  const put = (next: readonly SavedTheme[]) => {
    const saved = changeOwn({ themes: next });
    if (!saved)
      notify(
        t(
          "There is no room to save the theme.",
          "Не хватает места, чтобы сохранить тему.",
        ),
        { tone: "error" },
      );
    return saved;
  };
  const add = (name: string, value: unknown) =>
    put([...themes, { id: crypto.randomUUID(), name, theme: value }]);
  const update = (item: SavedTheme, patch: Partial<SavedTheme>) =>
    put(themes.map((row) => (row.id === item.id ? { ...row, ...patch } : row)));
  const remove = (item: SavedTheme) => {
    if (put(themes.filter(({ id }) => id !== item.id)))
      notify(t("Theme deleted", "Тема удалена"), {
        action: {
          label: t("Undo", "Отменить"),
          run: () => void changeOwn({ themes }),
        },
      });
  };
  async function open(file: File) {
    try {
      if (file.size > 100_000) throw new Error("large");
      const next = pastedTheme(await file.text(), theme).theme;
      if (add(file.name.replace(/\.\w+$/, "").slice(0, 60) || title, next))
        revealTheme(() => change({ theme: next }));
    } catch {
      notify(t("This is not a Genyxo theme.", "Это не тема Genyxo."), {
        tone: "error",
      });
    }
  }
  return (
    <Section
      title={title}
      action={
        <span className="gx-set-actions">
          <Button disabled={full} onClick={() => input.current?.click()}>
            {t("Open a file", "Открыть файл")}
          </Button>
          <Button icon="plus" disabled={full} onClick={() => setNaming("new")}>
            {t("Save the current one", "Сохранить текущую")}
          </Button>
          <input
            ref={input}
            type="file"
            hidden
            accept="application/json,text/plain,.json,.txt"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void open(file);
            }}
          />
        </span>
      }
    >
      <div
        className="gx-presets"
        data-setting="own-themes"
        role="group"
        aria-label={title}
      >
        {themes.map((item) => {
          const value = readThemeValue(item.theme);
          const view = value[tone];
          const active = JSON.stringify(value) === now;
          return (
            <span key={item.id} className="gx-own-theme">
              <button
                type="button"
                aria-pressed={active}
                onClick={(event) =>
                  revealTheme(
                    () => change({ theme: value }),
                    event.currentTarget,
                  )
                }
              >
                <span
                  style={{ background: view.background, color: view.accent }}
                  aria-hidden="true"
                >
                  Aa
                </span>
                {item.name}
              </button>
              <Menu
                className="gx-icon-button"
                label={t(`Actions: ${item.name}`, `Действия: ${item.name}`)}
                trigger={<Icon name="more" />}
                items={[
                  {
                    label: t(
                      "Save current colors here",
                      "Записать сюда текущий вид",
                    ),
                    icon: "check",
                    disabled: active,
                    onSelect: () => void update(item, { theme }),
                  },
                  {
                    label: t("Rename", "Переименовать"),
                    icon: "pencil",
                    onSelect: () => setNaming(item),
                  },
                  {
                    label: t("Duplicate", "Создать копию"),
                    icon: "copy",
                    disabled: full,
                    onSelect: () =>
                      void add(
                        t(`${item.name} (copy)`, `${item.name} (копия)`),
                        item.theme,
                      ),
                  },
                  {
                    label: t("Save to a file", "Сохранить в файл"),
                    icon: "download",
                    onSelect: () =>
                      saveFile(
                        copyableTheme(value, tone, mode),
                        `${item.name.replace(/[^\p{L}\p{N} _-]+/gu, "") || "genyxo"}.json`,
                      ),
                  },
                  "-",
                  {
                    label: t("Delete", "Удалить"),
                    icon: "trash",
                    danger: true,
                    onSelect: () => remove(item),
                  },
                ]}
              />
            </span>
          );
        })}
        {!themes.length && (
          <p className="gx-set-empty">
            {t(
              "Set colors and fonts below, then save them as your theme.",
              "Настройте цвета и шрифты ниже и сохраните их как свою тему.",
            )}
          </p>
        )}
      </div>
      {naming && (
        <TextDialog
          title={t("Theme name", "Название темы")}
          label={t("Theme name", "Название темы")}
          value={naming === "new" ? "" : naming.name}
          onClose={() => setNaming(null)}
          onSave={(name) => {
            if (naming === "new") add(name, theme);
            else update(naming, { name });
          }}
        />
      )}
    </Section>
  );
}
