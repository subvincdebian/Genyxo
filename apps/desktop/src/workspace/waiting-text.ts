import { stepName } from "./step-names.ts";

type Translate = (en: string, ru: string) => string;

export function latestThought(thought: string) {
  const headings = [...thought.matchAll(/^\*\*([^*\n]{3,80})\*\*\s*$/gm)];
  return headings.at(-1)?.[1].trim() ?? "";
}

export function waitingText(
  {
    step,
    thought,
    model,
    seconds,
  }: {
    step: string | null;
    thought: string;
    model: string | null;
    seconds: number;
  },
  t: Translate,
) {
  if (step && step !== "Generating response") return stepName(step, t);
  const heading = latestThought(thought);
  if (heading) return heading;
  if (seconds >= 15)
    return t(
      "Taking longer than usual, still working",
      "Дольше обычного, но работа идёт",
    );
  if (!model || seconds < 2)
    return t("Reading your message", "Читаю сообщение");
  return seconds < 7
    ? t(`Asking ${model}`, `Спрашиваю ${model}`)
    : t(`${model} is thinking it over`, `${model} обдумывает ответ`);
}
