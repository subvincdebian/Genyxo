import { useState } from "react";
import { creditWord, requestWord } from "../chat-work";
import { usePreferences } from "../preferences-context";
import { Button } from "../ui";
import { planSteps } from "./control";
import type { Flags } from "./PetHands";

export function PlanCard({
  steps,
  cost,
  flags,
  onEditing,
  onChoose,
}: {
  steps: readonly string[];
  cost: number | null;
  flags: Flags;
  onEditing: (editing: boolean) => void;
  onChoose: (plan: readonly string[] | null) => void;
}) {
  const { t, lang } = usePreferences();
  const [draft, setDraft] = useState<string | null>(null);
  const plan = draft === null ? steps : planSteps(draft.split("\n"));
  const looks = plan.length + 1;
  const price = (cost ?? 0) * looks;
  const estimate =
    cost === null
      ? `≈ ${looks} ${requestWord(looks, lang)}`
      : price
        ? `≈ ${price} ${creditWord(price, lang)}`
        : t("free", "бесплатно");
  return (
    <section
      className="gx-pet-card is-nudge is-plan"
      data-zone=""
      role="alertdialog"
      aria-label={t("Plan", "План")}
      {...flags}
    >
      <header>
        <strong>{t("Plan", "План")}</strong>
        {plan.length > 0 && (
          <small
            title={
              cost === null
                ? t(
                    "Auto picks a model and its price for every request",
                    "Авто выбирает модель и её цену на каждый запрос",
                  )
                : t(
                    "One request to the model for every look at the screen",
                    "Один запрос к модели на каждый взгляд на экран",
                  )
            }
          >
            {estimate}
          </small>
        )}
      </header>
      {draft === null ? (
        <ol>
          {steps.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ol>
      ) : (
        <textarea
          autoFocus
          rows={Math.min(8, Math.max(3, draft.split("\n").length))}
          value={draft}
          aria-label={t("Steps, one per line", "Шаги, по одному в строке")}
          onChange={({ target }) => setDraft(target.value)}
        />
      )}
      <footer>
        <Button onClick={() => onChoose(null)}>{t("Cancel", "Отмена")}</Button>
        {draft === null && (
          <Button
            onClick={() => {
              setDraft(steps.join("\n"));
              onEditing(true);
            }}
          >
            {t("Edit", "Изменить")}
          </Button>
        )}
        <Button
          tone="primary"
          disabled={!plan.length}
          onClick={() => onChoose(plan)}
        >
          {t("Begin", "Начать")}
        </Button>
      </footer>
    </section>
  );
}
