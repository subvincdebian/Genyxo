"use client";
import { useState } from "react";
import type { Appearance } from "@/shared/lib/appearance";
import { CODE_THEMES, findCodeTheme } from "@/shared/lib/code-themes";
import { CODE_FONTS } from "@/shared/lib/fonts";
import {
  changePersonal,
  MAX_THEMES,
  usePersonal,
  type SavedTheme,
} from "@/shared/lib/personal-settings";
import { exportTheme, importTheme } from "@/shared/lib/theme-codec";
import { Select } from "@/shared/ui/Select";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { AnswerCode } from "@/widgets/chat";
import { saveFile } from "../model/files";
import { TextDialog, useFeedback } from "./AccountFeedback";
import { Action, Row, Section, useAccountText } from "./account-ui";
import { FileButton, Toggle } from "./list-parts";
import { RecordList } from "./RecordList";
import page from "./ProfilePage.module.css";
import styles from "./RecordList.module.css";

const SAMPLE = `type Order = { id: number; paid: boolean };

export function unpaid(orders: Order[]) {
  return orders.filter((order) => !order.paid).slice(0, 10);
}`;

export function ThemeSchedule() {
  const { text } = useAccountText();
  const { schedule } = usePersonal();
  const label = text("theme_schedule", "Switch by time");
  const times = [
    ["light", text("schedule_light", "Light from")],
    ["dark", text("schedule_dark", "Dark from")],
  ] as const;
  return (
    <>
      <Row
        title={label}
        description={text(
          "theme_schedule_help",
          "Use your own hours instead of the device setting.",
        )}
      >
        <Toggle
          label={label}
          checked={schedule.on}
          onChange={(on) => changePersonal({ schedule: { ...schedule, on } })}
        />
      </Row>
      {schedule.on &&
        times.map(([tone, title]) => (
          <Row key={tone} title={title}>
            <input
              type="time"
              required
              className={styles.date}
              aria-label={title}
              value={schedule[tone]}
              onChange={(event) => {
                if (event.target.value)
                  changePersonal({
                    schedule: {
                      ...schedule,
                      [tone]: event.target.value.slice(0, 5),
                    },
                  });
              }}
            />
          </Row>
        ))}
    </>
  );
}

export function CodeLook({
  font,
  onFont,
}: {
  font: string;
  onFont: (font: string) => void;
}) {
  const { text } = useAccountText();
  const { codeTheme } = usePersonal();
  const fontLabel = text("code_font", "Code font");
  const themeLabel = text("code_theme", "Code colors");
  return (
    <Section title={text("code_look", "Code")}>
      <div className={page.group}>
        <Row title={fontLabel}>
          <Select
            aria-label={fontLabel}
            value={font}
            onChange={(event) => onFont(event.target.value)}
          >
            <option value="">{text("system", "System")}</option>
            {font && !CODE_FONTS.some(({ name }) => name === font) && (
              <option value={font}>{font}</option>
            )}
            {CODE_FONTS.map(({ name }) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </Row>
        <Row title={themeLabel}>
          <Select
            aria-label={themeLabel}
            value={codeTheme}
            onChange={(event) =>
              changePersonal({
                codeTheme: findCodeTheme(event.target.value).id,
              })
            }
          >
            {CODE_THEMES.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Select>
        </Row>
      </div>
      <AnswerCode key={codeTheme} language="ts" code={SAMPLE} />
    </Section>
  );
}

export function OwnThemes({
  value,
  tone,
  onUse,
}: {
  value: Appearance;
  tone: "light" | "dark";
  onUse: (value: Appearance) => void;
}) {
  const { text } = useAccountText();
  const { notify, report } = useFeedback();
  const { themes } = usePersonal();
  const [naming, setNaming] = useState<SavedTheme | "new" | null>(null);
  const title = text("own_themes", "Your themes");
  const now = JSON.stringify(value);
  const full = themes.length >= MAX_THEMES;
  const put = (next: readonly SavedTheme[]) => {
    const saved = changePersonal({ themes: next });
    if (!saved)
      report(
        new Error(
          text("no_room", "This browser has no room to save the theme."),
        ),
      );
    return saved;
  };
  const add = (name: string, appearance: Appearance) =>
    put([
      ...themes,
      { id: crypto.randomUUID(), name: name.slice(0, 60), appearance },
    ]);
  const change = (item: SavedTheme, patch: Partial<SavedTheme>) =>
    put(themes.map((row) => (row.id === item.id ? { ...row, ...patch } : row)));
  const remove = (items: readonly SavedTheme[]) => {
    const gone = new Set(items.map(({ id }) => id));
    if (put(themes.filter(({ id }) => !gone.has(id))))
      notify(text("deleted", "Deleted"), {
        label: text("undo", "Undo"),
        run: () => void changePersonal({ themes }),
      });
  };
  const open = async (file: File) => {
    try {
      if (file.size > 100_000) throw new Error();
      const { appearance } = importTheme(await file.text(), value);
      if (add(file.name.replace(/\.\w+$/, "") || title, appearance))
        onUse(appearance);
    } catch {
      report(
        new Error(text("theme_wrong_file", "This is not a Genyxo theme.")),
      );
    }
  };
  const tools = (
    <>
      <Action disabled={full} onClick={() => setNaming("new")}>
        <WorkspaceIcon name="plus" size={16} />
        {text("theme_save", "Save the current one")}
      </Action>
      <FileButton
        label={text("open_file", "Open a file")}
        accept="application/json,text/plain,.json,.txt"
        disabled={full}
        onFile={(file) => void open(file)}
      />
    </>
  );
  return (
    <Section title={title}>
      <RecordList
        id="themes"
        label={title}
        items={themes}
        keyOf={(item) => item.id}
        nameOf={(item) => item.name}
        columns={[
          {
            id: "name",
            label: text("list_name", "Name"),
            value: (item) => item.name,
            show: (item) => {
              const { background, accent } = item.appearance[tone];
              return (
                <span className={styles.cell}>
                  <span
                    className={styles.swatch}
                    style={{ background, color: accent }}
                    aria-hidden="true"
                  >
                    Aa
                  </span>
                  <span>{item.name}</span>
                  {JSON.stringify(item.appearance) === now && (
                    <small>{text("set_in_use", "In use")}</small>
                  )}
                </span>
              );
            },
            fixed: true,
          },
        ]}
        tools={tools}
        onOpen={(item) => onUse(item.appearance)}
        menu={(item) => [
          {
            label: text("theme_use", "Use this theme"),
            icon: "check",
            run: () => onUse(item.appearance),
          },
          {
            label: text("theme_update", "Save current colors here"),
            icon: "restore",
            run: () => void change(item, { appearance: value }),
          },
          {
            label: text("rename", "Rename"),
            icon: "edit",
            run: () => setNaming(item),
          },
          {
            label: text("duplicate", "Duplicate"),
            icon: "copy",
            run: () => {
              if (!full) add(`${item.name} 2`, item.appearance);
            },
          },
          {
            label: text("export_save", "Save to a file"),
            icon: "download",
            run: () =>
              saveFile(
                exportTheme(item.appearance, tone),
                `${item.name.replace(/[^\p{L}\p{N}]+/gu, "-")}.json`,
                "application/json",
              ),
          },
          {
            label: text("delete", "Delete"),
            icon: "trash",
            danger: true,
            run: () => remove([item]),
          },
        ]}
        bulk={[
          {
            label: text("delete", "Delete"),
            icon: "trash",
            danger: true,
            run: remove,
          },
        ]}
        empty={
          <>
            <p>
              {text(
                "themes_empty",
                "Change the colors above and save them as your own theme.",
              )}
            </p>
            <span className={styles.buttons}>{tools}</span>
          </>
        }
      />
      {naming && (
        <TextDialog
          title={text("theme_name", "Theme name")}
          label={text("theme_name", "Theme name")}
          maxLength={60}
          value={naming === "new" ? "" : naming.name}
          onSave={(name) => {
            if (naming === "new") add(name, value);
            else change(naming, { name });
          }}
          onClose={() => setNaming(null)}
        />
      )}
    </Section>
  );
}
