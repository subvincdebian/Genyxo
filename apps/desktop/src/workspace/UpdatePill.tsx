import { usePreferences } from "./preferences-context";
import { Icon, Spinner, useFeedback } from "./ui";
import { downloadUpdate, restartToUpdate, useUpdate } from "./update-store";

export function UpdatePill({
  onRestart = (run) => run(),
}: {
  onRestart?: (run: () => void) => void;
}) {
  const { t } = usePreferences();
  const { report } = useFeedback();
  const { state, version, percent } = useUpdate();
  if (state === "disabled" || state === "current" || state === "checking")
    return null;
  const busy = state === "downloading" || state === "restarting";
  const label = {
    available: t("Update Available", "Доступно обновление"),
    downloading: t("Downloading Update", "Загрузка обновления"),
    ready: t("Restart to Update", "Перезапустить и обновить"),
    restarting: t("Restarting", "Перезапуск"),
    failed: t("Update failed. Try again", "Не обновилось. Повторить"),
  }[state];
  const press = () => {
    if (state === "ready")
      onRestart(() => void restartToUpdate().catch(report));
    else void downloadUpdate().catch(report);
  };
  return (
    <button
      type="button"
      className="gx-update"
      data-state={state}
      disabled={busy}
      title={t(`Version ${version}`, `Версия ${version}`)}
      onClick={press}
    >
      {state === "downloading" && (
        <span
          className="gx-update-progress"
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
          ref={(bar) => {
            if (bar) bar.style.transform = `scaleX(${(percent ?? 0) / 100})`;
          }}
        />
      )}
      <span key={state} className="gx-update-label">
        {state === "restarting" && <Spinner />}
        {state === "failed" && <Icon name="retry" />}
        {label}
        {state === "downloading" && percent !== null && (
          <span className="gx-update-percent">{percent}%</span>
        )}
        {state === "ready" && <Icon name="forward" />}
      </span>
    </button>
  );
}
