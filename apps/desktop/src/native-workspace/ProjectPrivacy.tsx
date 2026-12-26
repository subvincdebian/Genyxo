import { useState } from "react";
import type { Text } from "../p02/preferences";
import {
  clearProjectSession,
  session,
  sessionEpoch,
} from "../local-projects/store";

function snapshot() {
  return { epoch: sessionEpoch(), entries: [...session.entries()] };
}
function unchanged(previous: ReturnType<typeof snapshot>) {
  return (
    previous.epoch === sessionEpoch() &&
    previous.entries.length === session.size &&
    previous.entries.every(([id, docs]) => session.get(id) === docs)
  );
}
export function ProjectPrivacy({ t }: { t: Text }) {
  const [confirm, request] = useState<ReturnType<typeof snapshot> | null>(null);
  const [message, result] = useState("");
  const count = [...session.values()].reduce((n, docs) => n + docs.length, 0);
  return (
    <section className="native-preferences-section">
      <h3>{t("This window", "Это окно")}</h3>
      <p>
        {t(
          "Imported project file copies: ",
          "Импортированные копии файлов проекта: ",
        )}
        {count}
      </p>
      <p className="muted">
        {t(
          "Only text copies imported into local projects in this window are cleared. Original files, project names, previews opened separately, and account data are unchanged.",
          "Очищаются только текстовые копии, импортированные в локальные проекты этого окна. Исходные файлы, названия проектов, отдельно открытые просмотры и данные аккаунта не изменятся.",
        )}
      </p>
      {!confirm ? (
        <button
          className="native-secondary"
          type="button"
          disabled={!count}
          onClick={() => {
            result("");
            request(snapshot());
          }}
        >
          {t("Clear imported copies…", "Очистить импортированные копии…")}
        </button>
      ) : (
        <>
          <p>
            {t(
              "Clear all imported project copies in this window? They cannot be restored without importing the files again.",
              "Очистить все импортированные копии проектов в этом окне? Для восстановления придётся импортировать файлы заново.",
            )}
          </p>
          <div className="native-button-row">
            <button
              type="button"
              className="native-secondary"
              onClick={() => request(null)}
            >
              {t("Cancel", "Отмена")}
            </button>
            <button
              type="button"
              className="native-secondary"
              onClick={() => {
                if (unchanged(confirm)) {
                  clearProjectSession();
                  result(
                    t(
                      "Imported copies cleared in this window.",
                      "Импортированные копии в этом окне очищены.",
                    ),
                  );
                } else
                  result(
                    t(
                      "The file selection changed. Nothing was cleared.",
                      "Список файлов изменился. Ничего не очищено.",
                    ),
                  );
                request(null);
              }}
            >
              {t("Confirm clearing copies", "Подтвердить очистку копий")}
            </button>
          </div>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
