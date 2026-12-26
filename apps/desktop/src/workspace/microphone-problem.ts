import { usePreferences } from "./preferences-context";

export function useMicrophoneProblem() {
  const { t, explain } = usePreferences();
  return (reason: unknown): string => {
    switch (reason) {
      case "denied":
        return t(
          "Microphone access is off. Allow it in Windows settings.",
          "Нет доступа к микрофону. Разрешите его в настройках Windows.",
        );
      case "silent":
        return t(
          "The microphone recorded silence. Choose another one or check that it is not muted.",
          "Микрофон записал тишину. Выберите другой или проверьте, не выключен ли звук на нём.",
        );
      case "no-microphone":
        return t("No microphone found.", "Микрофон не найден.");
      case "in-use":
        return t(
          "The microphone did not start. Another app may be using it.",
          "Микрофон не включился. Возможно, его занимает другая программа.",
        );
      case "empty":
        return t(
          "No speech was recognized. Try again closer to the microphone.",
          "Речь не распознана. Попробуйте ещё раз, ближе к микрофону.",
        );
      default:
        return explain(reason);
    }
  };
}
