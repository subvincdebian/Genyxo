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
  };
}
