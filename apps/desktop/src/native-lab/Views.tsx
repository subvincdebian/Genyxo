import { isRunning, type Auth, type Turn } from "./contract";
import type { Text } from "../p02/preferences";
const stateCopy = (t: Text) => ({
  disabled: t(
    "The native lab is disabled.",
    "Нативный тестовый режим отключён.",
  ),
  "signed-out": t(
    "Not signed in to the local lab.",
    "Вход в локальный стенд не выполнен.",
  ),
  "awaiting-browser": t(
    "Finish approval in your browser.",
    "Подтвердите вход в браузере.",
  ),
  "signed-in": t(
    "Signed in to the local lab.",
    "Вход в локальный стенд выполнен.",
  ),
  unavailable: t(
    "The local lab is unavailable.",
    "Локальный стенд недоступен.",
  ),
});
export function LabAccount({
  auth,
  busy,
  error,
  action,
  t,
}: {
  auth: Auth | null;
  busy: boolean;
  error: boolean;
  action: (a: "begin" | "logout" | "status") => void;
  t: Text;
}) {
  return (
    <section
      className="preview labcard"
      aria-label={t("Local account lab", "Локальный стенд аккаунта")}
    >
      <strong>{t("Local account lab", "Локальный стенд аккаунта")}</strong>
      <p>
        {t(
          "Synthetic identity only. No real Genyxo account, paid request or stored account data.",
          "Только тестовая учётная запись. Без настоящего аккаунта Genyxo, платных запросов и сохранения данных аккаунта.",
        )}
      </p>
      <p role="status" data-testid="native-auth-status">
        {busy
          ? t("Checking…", "Проверяем…")
          : auth
            ? stateCopy(t)[auth.state]
            : t("Reading native status…", "Считываем состояние…")}
      </p>
      {error && (
        <p role="alert">
          {t(
            "The lab action did not finish. Check status before retrying.",
            "Действие на стенде не завершилось. Проверьте статус перед повтором.",
          )}
        </p>
      )}
      {!busy && auth?.state === "awaiting-browser" && auth.verificationCode && (
        <p>
          {t(
            "Match the code shown in the browser:",
            "Сверьте код с браузером:",
          )}{" "}
          <b data-testid="native-verification-code">{auth.verificationCode}</b>
        </p>
      )}
      <div className="chips">
        {auth?.state === "signed-out" && (
          <button disabled={busy} onClick={() => action("begin")}>
            {t("Sign in to lab", "Войти на стенд")}
          </button>
        )}
        {auth?.state === "awaiting-browser" && (
          <button disabled={busy} onClick={() => action("logout")}>
            {t("Cancel lab sign-in", "Отменить тестовый вход")}
          </button>
        )}
        {auth?.state === "signed-in" && (
          <button disabled={busy} onClick={() => action("logout")}>
            {t("Sign out of lab", "Выйти со стенда")}
          </button>
        )}
        {(auth?.state === "unavailable" || auth?.state === "disabled") && (
          <button disabled={busy} onClick={() => action("status")}>
            {t("Recheck lab status", "Проверить статус")}
          </button>
        )}
      </div>
    </section>
  );
}
const statusCopy = (t: Text) => ({
  waiting: t("Waiting for the local stream…", "Ожидаем локальный поток…"),
  streaming: t("Receiving test response…", "Получаем тестовый ответ…"),
  stopping: t(
    "Waiting for the native stop confirmation…",
    "Ожидаем подтверждения остановки…",
  ),
  done: t("Test response complete.", "Тестовый ответ получен."),
  cancelled: t("Test stream stopped.", "Тестовый поток остановлен."),
  interrupted: t(
    "Test stream interrupted. Not retried automatically.",
    "Тестовый поток прерван. Автоповтора нет.",
  ),
});
export function LabResponses({
  turns,
  stop,
  t,
}: {
  turns: readonly Turn[];
  stop: () => void;
  t: Text;
}) {
  const states = statusCopy(t);
  return (
    <>
      {turns.map((turn, i) => (
        <section
          className="labturn"
          key={turn.requestId}
          aria-label={t("Local test response", "Локальный тестовый ответ")}
        >
          <p className="bubble">{turn.prompt}</p>
          {turn.answer && (
            <p className="response" data-testid="native-response">
              {turn.answer}
            </p>
          )}
          <p
            className="muted"
            data-testid="native-stream-status"
            role={i === turns.length - 1 ? "status" : undefined}
          >
            {states[turn.state]}
          </p>
          {isRunning(turn.state) && (
            <div className="chips">
              <button disabled={turn.state === "stopping"} onClick={stop}>
                {t("Stop test response", "Остановить тестовый ответ")}
              </button>
            </div>
          )}
        </section>
      ))}
    </>
  );
}
