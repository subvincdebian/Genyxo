import { useRef } from "react";
import { FOCUS_KEY } from "../../native-workspace/wellbeing";
import { saveDesktop, desktopState } from "../desktop-store";
import { interactions, updateInteractions } from "../interactions";
import { changeOwn, ownSettings } from "../own-settings";
import { usePreferences } from "../preferences-context";
import { saveFile } from "../save-file";
import { Button, useFeedback } from "../ui";
import { Section, Setting } from "./parts";
import { packSettings, unpackSettings, type Moved } from "./transfer-data";

const LARGEST = 2_000_000;

export function Transfer() {
  const { t, appearance, lang, theme, change } = usePreferences();
  const { notify, report, confirm } = useFeedback();
  const input = useRef<HTMLInputElement>(null);
  const pack = async () =>
    packSettings(
      {
        appearance,
        lang,
        theme,
        own: ownSettings(),
        interactions: interactions(),
        desktop: await desktopState(),
      },
      localStorage,
    );
  async function apply(moved: Moved) {
    for (const [key, value] of Object.entries(moved.kept))
      localStorage.setItem(key, value);
    localStorage.setItem(FOCUS_KEY, moved.focus);
    window.dispatchEvent(new Event("genyxo:focus-changed"));
    changeOwn(moved.own);
    updateInteractions(moved.interactions);
    change({
      appearance: moved.appearance,
      lang: moved.lang,
      theme: moved.theme,
    });
    const { downloads: _own, words: _words, ...prefs } = moved.desktop.prefs;
    await saveDesktop(prefs, moved.desktop.autostart);
  }
  async function open(file: File) {
    let moved: Moved;
    try {
      if (file.size > LARGEST) throw new Error("large");
      moved = unpackSettings(await file.text());
    } catch {
      notify(
        t(
          "This is not a Genyxo settings file.",
          "Это не файл настроек Genyxo.",
        ),
        { tone: "error" },
      );
      return;
    }
    confirm({
      title: t("Replace the settings?", "Заменить настройки?"),
      text: t(
        "The settings of this app will become the same as in the file. Chats and files will not change.",
        "Настройки приложения станут такими же, как в файле. Чаты и файлы не изменятся.",
      ),
      action: t("Replace", "Заменить"),
      onConfirm: () =>
        void (async () => {
          const before = unpackSettings(await pack());
          try {
            await apply(moved);
            notify(t("Settings are moved", "Настройки перенесены"), {
              action: {
                label: t("Undo", "Отменить"),
                run: () =>
                  void apply(before).catch((error: unknown) => report(error)),
              },
            });
          } catch (error) {
            report(error);
          }
        })(),
    });
  }
  return (
    <Section>
      <Setting
        id="transfer"
        label={t(
          "Move settings to another computer",
          "Перенести настройки на другой компьютер",
        )}
        note={t(
          "One file with all sections. Without passwords, keys and chats",
          "Один файл со всеми разделами. Без паролей, ключей и чатов",
        )}
      >
        <span className="gx-value">
          <Button
            icon="download"
            onClick={() =>
              void pack().then(
                (source) => saveFile(source, "genyxo-settings.json"),
                (error: unknown) => report(error),
              )
            }
          >
            {t("Save", "Сохранить")}
          </Button>
          <Button onClick={() => input.current?.click()}>
            {t("Open a file", "Открыть файл")}
          </Button>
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
        </span>
      </Setting>
    </Section>
  );
}
