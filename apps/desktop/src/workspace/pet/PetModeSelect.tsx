import { usePreferences } from "../preferences-context";
import type { HandMode } from "./control";

export type PetMode = "talk" | HandMode;

export function PetModeSelect({
  mode,
  onMode,
}: {
  mode: PetMode;
  onMode: (mode: PetMode) => void;
}) {
  const { t } = usePreferences();
  return (
    <select
      className="gx-select gx-pet-mode"
      aria-label={t("What the pet does", "Что делает питомец")}
      data-on={mode !== "talk" || undefined}
      value={mode}
      onChange={({ target }) =>
        onMode(
          target.value === "do" || target.value === "show"
            ? target.value
            : "talk",
        )
      }
    >
      <option value="talk">{t("Answers", "Отвечает")}</option>
      <option value="do">{t("Does it", "Делает")}</option>
      <option value="show">{t("Shows how", "Показывает")}</option>
    </select>
  );
}
