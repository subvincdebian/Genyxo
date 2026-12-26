import { syncInteractions, useInteractions } from "../interactions";
import { usePreferences } from "../preferences-context";
import { Spinner } from "../ui";

export function SyncNote() {
  const { t } = usePreferences();
  const { sync } = useInteractions();
  return (
    <p className="gx-set-note gx-sync" role="status" data-state={sync}>
      {sync === "saving" && <Spinner />}
      {
        {
          ready: t("Shared with the Genyxo site.", "Общие с сайтом Genyxo."),
          saving: t("Saving", "Сохраняю"),
          outdated: t(
            "Saved on this computer. It will sync with the site after the server is updated.",
            "Сохранено на этом компьютере. С сайтом синхронизируется после обновления сервера.",
          ),
          failed: t(
            "Saved on this computer. The site did not respond.",
            "Сохранено на этом компьютере. Сайт не ответил.",
          ),
        }[sync]
      }
      {sync === "failed" && (
        <button type="button" onClick={() => void syncInteractions()}>
          {t("Try again", "Повторить")}
        </button>
      )}
    </p>
  );
}
