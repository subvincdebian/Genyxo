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
    chart: {
      icon: "chart",
      tint: "purple",
      name: t("Chart", "График"),
      create: t("New chart", "Новый график"),
      hint: t(
        "Columns, lines, parts of a whole. PNG and PDF",
        "Столбцы, линии, части целого. PNG и PDF",
      ),
      ask: t(
        "What should this chart show?",
        "Что должен показать этот график?",
      ),
    },
    board: {
      icon: "board",
      tint: "yellow",
      name: t("Board", "Доска"),
      create: t("New board", "Новая доска"),
      hint: t(
        "Sticky notes, schemes and arrows without edges",
        "Стикеры, схемы и стрелки без краёв",
      ),
      ask: t("What should this board lay out?", "Что разложить на этой доске?"),
    },
    design: {
      icon: "design",
      tint: "pink",
      name: t("Mock-up", "Макет"),
      create: t("New mock-up", "Новый макет"),
      hint: t(
        "App screens, posters and posts. PNG and PDF",
        "Экраны, постеры и посты. PNG и PDF",
      ),
      ask: t(
        "What should this mock-up look like?",
        "Каким должен быть этот макет?",
      ),
    },
  };
}
