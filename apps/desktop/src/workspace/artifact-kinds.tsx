import type { ArtifactKind } from "./artifact-types";
import type { IconName } from "./icons";
import { usePreferences } from "./preferences-context";

export type KindLook = Readonly<{
  icon: IconName;
  tint: string;
  name: string;
  create: string;
  hint: string;
  ask: string;
}>;

export function useArtifactKinds(): Readonly<Record<ArtifactKind, KindLook>> {
  const { t } = usePreferences();
  return {
    doc: {
      icon: "doc",
      tint: "blue",
      name: t("Document", "Документ"),
      create: t("New document", "Новый документ"),
      hint: t(
        "Reports, essays, lab work. PDF and Word",
        "Отчёты, эссе, лабораторные. PDF и Word",
      ),
      ask: t(
        "What should this document be about?",
        "О чём должен быть этот документ?",
      ),
    },
    slides: {
      icon: "slides",
      tint: "orange",
      name: t("Presentation", "Презентация"),
      create: t("New presentation", "Новая презентация"),
      hint: t(
        "Slides with themes and a show. PowerPoint and PDF",
        "Слайды с темами и показом. PowerPoint и PDF",
      ),
      ask: t(
        "What should this presentation be about?",
        "О чём должна быть эта презентация?",
      ),
    },
    sheet: {
      icon: "table",
      tint: "green",
      name: t("Spreadsheet", "Таблица"),
      create: t("New spreadsheet", "Новая таблица"),
      hint: t(
        "Formulas, sorting and totals. Excel and CSV",
        "Формулы, сортировка, итоги. Excel и CSV",
      ),
      ask: t(
        "What should this spreadsheet count?",
        "Что должна считать эта таблица?",
      ),
    },
  };
}
