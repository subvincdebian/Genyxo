import type { Text } from "../p02/preferences";
import type { Account } from "./contracts";
import { WorkspaceSkeleton } from "./WorkspaceSkeleton";

type Scope = "canReadCatalog" | "canReadHistory" | "canChat" | "canStop";
const scopes: ReadonlyArray<readonly [Scope, string, string]> = [
  ["canReadCatalog", "Model catalog", "Каталог моделей"],
  ["canReadHistory", "Saved conversations", "Сохранённые чаты"],
  ["canChat", "Send to a model", "Отправка модели"],
  ["canStop", "Request stop", "Запрос остановки"],
];

export function DesktopCapabilities({
  t,
  account,
  connected,
  localCode,
  openProjects,
  compare,
}: {
  t: Text;
  account: Readonly<Pick<Account, "state" | Scope>>;
  connected: boolean | null;
  localCode: boolean;
  openProjects: () => void;
  compare: () => void;
}) {
  const state = localCode
    ? t(
        "No Account access in a separate Code window.",
        "В отдельном окне Code нет доступа к аккаунту.",
      )
    : connected === null
      ? t("Checking the native connection…", "Проверяем нативное подключение…")
      : !connected || account.state === "unavailable"
        ? t(
            "The native Account connection is unavailable.",
            "Нативное подключение к аккаунту недоступно.",
          )
        : account.state === "awaiting-browser"
          ? t("Waiting for sign-in approval.", "Ожидаем подтверждения входа.")
          : account.state === "signed-out"
            ? t("Not signed in.", "Вход не выполнен.")
            : t("Signed in.", "Вход выполнен.");
  const eligible =
    !localCode && connected === true && account.state === "signed-in";
  const pending = !localCode && connected === null;

  return (
    <>
      <section
        className="native-preferences-section"
        aria-label={t("Current Account permissions", "Текущие права аккаунта")}
      >
        <h3>{t("Current Account permissions", "Текущие права аккаунта")}</h3>
        <p role="status">{state}</p>
        {pending ? (
          <WorkspaceSkeleton shape="permissions" />
        ) : (
          <dl className="prototype-capability-list">
            {scopes.map(([key, en, ru]) => (
              <div key={key}>
                <dt>{t(en, ru)}</dt>
                <dd>
                  {eligible && account[key]
                    ? t("Permission reported", "Право подтверждено")
                    : t(
                        "Not available in this session",
                        "Недоступно в этом сеансе",
                      )}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <p className="muted">
          {t(
            "A reported permission is not a guarantee that a request will succeed. Sending still requires an available model; stopping is confirmed by the server. This page sends no requests.",
            "Наличие права не гарантирует успех запроса. Для отправки нужна доступная модель, а остановку подтверждает сервер. Эта страница не отправляет запросов.",
          )}
        </p>
      </section>
      <section
        className="native-preferences-section"
        aria-label={t("Local tools", "Локальные инструменты")}
      >
        <h3>{t("Local tools", "Локальные инструменты")}</h3>
        <p>
          {t(
            "Project file copies stay in this window. Text comparison checks only the text you supply, without writing files or running commands.",
            "Копии файлов проекта остаются в этом окне. Сравнение работает только с переданным текстом: оно не меняет файлы и не запускает команды.",
          )}
        </p>
        <div className="native-button-row">
          <button
            type="button"
            className="native-secondary"
            onClick={openProjects}
          >
            {t("Open local projects", "Открыть локальные проекты")}
          </button>
          <button type="button" className="native-secondary" onClick={compare}>
            {t("Compare texts", "Сравнить тексты")}
          </button>
        </div>
      </section>
    </>
  );
}
