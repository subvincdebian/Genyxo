import { createContext, useContext } from "react";
import { readPlanSteps } from "./plan-steps";
import { usePreferences } from "./preferences-context";
import { Button, Icon } from "./ui";

export const PlanMoved = createContext(false);

export function PlanSteps({
  source,
  done = 0,
  live = false,
}: {
  source: string;
  done?: number;
  live?: boolean;
}) {
  const { t } = usePreferences();
  const steps = readPlanSteps(source);
  if (!steps.length) return null;
  return (
    <ol className="gx-plan" aria-label={t("Plan", "План")}>
      {steps.map((step, index) => {
        const state =
          index < done ? "done" : live && index === done ? "active" : "waiting";
        return (
          <li
            key={index}
            data-state={state}
            aria-current={state === "active" ? "step" : undefined}
          >
            <span className="gx-plan-mark" aria-hidden="true">
              {state === "done" && <Icon name="check" />}
            </span>
            <span>{step}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function OfferedPlan({ source }: { source: string }) {
  return useContext(PlanMoved) ? null : <PlanSteps source={source} />;
}

export function PlanOffer({
  onStart,
  onChange,
}: {
  onStart: (text: string) => void;
  onChange: (text: string) => void;
}) {
  const { t } = usePreferences();
  return (
    <div className="gx-plan-offer">
      <Button
        tone="primary"
        onClick={() =>
          onStart(t("Start working on the plan.", "Начинай по плану."))
        }
      >
        {t("Start on the plan", "Начать по плану")}
      </Button>
      <Button
        onClick={() => onChange(`${t("Change the plan:", "Измени план:")} `)}
      >
        {t("Change the plan", "Изменить план")}
      </Button>
    </div>
  );
}
