import { useEffect, useState } from "react";
import type { Text } from "../p02/preferences";
import { nativeWorkspace } from "./bridge";
import type { Transcript } from "./contracts";
import { WorkspaceSkeleton } from "./WorkspaceSkeleton";

type View =
  | { state: "waiting" | "error" | "cleared" }
  | { state: "ready"; data: Transcript };
export function AccountTranscript({
  publicId,
  t,
}: {
  publicId: string;
  t: Text;
}) {
  const [retry, setRetry] = useState(0),
    [view, setView] = useState<View>({ state: "waiting" });
  useEffect(() => {
    let current = true;
    setView({ state: "waiting" });
    const clear = () => {
      current = false;
      setView({ state: "cleared" });
    };
    const timer = window.setTimeout(clear, 60_000);
    window.addEventListener("blur", clear);
    void nativeWorkspace.detail(publicId).then(
      (data) => {
        if (current) setView({ state: "ready", data });
      },
      () => {
        if (current) setView({ state: "error" });
      },
    );
    return () => {
      current = false;
      window.clearTimeout(timer);
      window.removeEventListener("blur", clear);
    };
  }, [publicId, retry]);
  if (view.state === "waiting")
    return (
      <>
        <p className="muted" role="status">
          {t("Loading conversation…", "Загружаем диалог…")}
        </p>
        <WorkspaceSkeleton shape="transcript" />
      </>
    );
  if (view.state !== "ready")
    return (
      <section aria-live="polite">
        <p>
          {view.state === "cleared"
            ? t("The preview has been cleared.", "Предпросмотр очищен.")
            : t(
                "This conversation could not be opened.",
                "Не удалось открыть этот диалог.",
              )}
        </p>
        <button
          className="native-secondary"
          onClick={() => setRetry((n) => n + 1)}
        >
          {t("Reload conversation", "Загрузить диалог снова")}
        </button>
      </section>
    );
  const data = view.data;
  return (
    <section
      className="native-saved-transcript"
      aria-label={t("Read-only transcript", "Диалог для чтения")}
    >
      <p className="muted">
        {t(
          "Read-only text preview.",
          "Текстовый предпросмотр, только для чтения.",
        )}
      </p>
      {data.hasEarlier && (
        <p className="muted">
          {t(
            "Showing the latest 25 text messages.",
            "Показаны последние 25 текстовых сообщений.",
          )}
        </p>
      )}
      {!data.messages.length && (
        <p>
          {t(
            "No text messages in this conversation.",
            "В этом диалоге нет текстовых сообщений.",
          )}
        </p>
      )}
      <ol>
        {data.messages.map((m, i) => (
          <li key={i}>
            <strong>
              {m.role === "user" ? t("You", "Вы") : t("Assistant", "Ассистент")}
            </strong>
            <p>{m.text}</p>
            {m.truncated && (
              <small>{t("Message shortened.", "Сообщение сокращено.")}</small>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
