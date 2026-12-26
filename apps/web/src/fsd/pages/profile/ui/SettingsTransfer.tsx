"use client";
import { readAppearance, saveAppearance } from "@/shared/lib/appearance";
import {
  getInteractions,
  updateInteractions,
} from "@/shared/lib/interaction-settings";
import {
  changePersonal,
  personalSettings,
} from "@/shared/lib/personal-settings";
import { readAccountTheme, setAccountTheme } from "@/shared/lib/theme";
import { dayKey, saveFile } from "../model/files";
import {
  packSettings,
  readLists,
  unpackSettings,
  type MovedSettings,
} from "../model/transfer";
import { useFeedback } from "./AccountFeedback";
import { Action, Row, Section, useAccountText } from "./account-ui";
import { FileButton } from "./list-parts";
import page from "./ProfilePage.module.css";
import styles from "./RecordList.module.css";

const current = (): MovedSettings => ({
  appearance: readAppearance(),
  mode: readAccountTheme(),
  personal: personalSettings(),
  interactions: getInteractions().settings,
  lists: readLists(localStorage),
});
function apply(next: MovedSettings) {
  for (const [key, value] of Object.entries(next.lists))
    localStorage.setItem(key, value);
  changePersonal(next.personal);
  saveAppearance(next.appearance);
  setAccountTheme(next.mode);
  void updateInteractions(next.interactions);
  document.dispatchEvent(new Event("genyxo:theme"));
}

export function SettingsTransfer() {
  const { text } = useAccountText();
  const { notify, report } = useFeedback();
  const open = async (file: File) => {
    try {
      const next = unpackSettings(await file.text());
      const before = current();
      apply(next);
      notify(text("transfer_done", "Settings are applied"), {
        label: text("undo", "Undo"),
        run: () => apply(before),
      });
    } catch {
      report(
        new Error(
          text(
            "transfer_wrong_file",
            "This is not a settings file from the Genyxo site.",
          ),
        ),
      );
    }
  };
  return (
    <Section title={text("transfer", "Move settings")}>
      <div className={page.group}>
        <Row
          title={text("transfer_file", "Settings file")}
          description={text(
            "transfer_help",
            "Themes, shortcuts, notifications, quiet hours and the look of lists. No passwords or keys.",
          )}
        >
          <span className={styles.buttons}>
            <FileButton
              label={text("open_file", "Open a file")}
              accept="application/json,.json"
              onFile={(file) => void open(file)}
            />
            <Action
              onClick={() =>
                saveFile(
                  packSettings(current()),
                  `genyxo-settings-${dayKey(new Date())}.json`,
                  "application/json",
                )
              }
            >
              {text("save", "Save")}
            </Action>
          </span>
        </Row>
      </div>
    </Section>
  );
}
