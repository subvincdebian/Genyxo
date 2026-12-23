import { useState } from "react";
import type { Text } from "../p02/preferences";
import { canBegin, type CatalogModel } from "./contract";
import type { useAccount } from "./useAccount";
type AccountView = ReturnType<typeof useAccount>;
const authText = (t: Text) => ({
  unavailable: t(
    "Native sign-in is not available.",
    "Нативный вход пока недоступен.",
  ),
  "signed-out": t(
    "Not signed in on this desktop.",
    "Вход в настольное приложение не выполнен.",
  ),
  "awaiting-browser": t(
    "Continue in your system browser.",
    "Продолжите в системном браузере.",
  ),
  "signed-in": t(
    "Native Account session confirmed.",
    "Сеанс аккаунта подтверждён.",
  ),
});
export function OfficialWeb({
  account,
  t,
  destination,
}: {
  account: AccountView;
  t: Text;
  destination: "account" | "chat";
}) {
  return (
    <>
      {account.canOpen && (
        <button
          type="button"
          disabled={!!account.opening}
          onClick={() => account.open(destination)}
          className="official-button"
        >
          {destination === "account"
            ? t("Open Account in browser", "Открыть аккаунт в браузере")
            : t("Open Genyxo chat in browser", "Открыть чат Genyxo в браузере")}
        </button>
      )}
      {account.openError === destination && (
        <p role="alert" className="muted">
          {t(
            "Could not open the official page. Try again.",
            "Не удалось открыть официальную страницу. Попробуйте снова.",
          )}
        </p>
      )}
    </>
  );
}
export function ProductionAccount({
  account,
  t,
}: {
  account: AccountView;
  t: Text;
}) {
  const a = account.status,
    state = a?.state ?? "unavailable";
  return (
    <section
      className="preview labcard"
      aria-label={t("Genyxo Account", "Аккаунт Genyxo")}
    >
      <strong>{t("Genyxo Account", "Аккаунт Genyxo")}</strong>
      <p role="status" data-testid="production-account-status">
        {account.busy
          ? t("Working…", "Выполняем…")
          : state === "unavailable" && canBegin(a)
            ? t(
                "Previous native sign-in did not finish. You can try again.",
                "Предыдущий нативный вход не завершился. Можно повторить.",
              )
            : authText(t)[state]}
      </p>
      {a?.state === "awaiting-browser" && a.verificationCode && (
        <p>
          {t(
            "Compare this code with the browser:",
            "Сверьте этот код с браузером:",
          )}{" "}
          <b>{a.verificationCode}</b>
        </p>
      )}
      <p className="muted">
        {t(
          "Profile, security, payment methods and credit activity are managed on the official website. Desktop never reads your browser session.",
          "Профиль, безопасность, способы оплаты и расход кредитов доступны на официальном сайте. Приложение не читает сессию браузера.",
        )}
      </p>
      <div className="chips">
        {canBegin(a) && (
          <button
            disabled={account.busy}
            onClick={() => account.account("begin")}
          >
            {t("Sign in to Genyxo", "Войти в Genyxo")}
          </button>
        )}
        {a?.state === "awaiting-browser" && (
          <button
            disabled={account.busy}
            onClick={() => account.account("cancel")}
          >
            {t("Cancel sign-in", "Отменить вход")}
          </button>
        )}
        {a?.state === "signed-in" && (
          <button
            disabled={account.busy}
            onClick={() => account.account("logout")}
          >
            {t("Sign out on this device", "Выйти на этом устройстве")}
          </button>
        )}
        {(a?.state === "signed-in" || state === "unavailable") && (
          <button
            disabled={account.busy}
            onClick={() => account.account("status")}
          >
            {t("Check native connection", "Проверить подключение")}
          </button>
        )}
        <OfficialWeb account={account} t={t} destination="account" />
        <OfficialWeb account={account} t={t} destination="chat" />
      </div>
      {account.accountError && (
        <p role="alert">
          {t(
            "Account action could not be confirmed.",
            "Не удалось подтвердить действие с аккаунтом.",
          )}
        </p>
      )}
    </section>
  );
}
export function CatalogChooser({
  account,
  t,
  onSelect,
}: {
  account: AccountView;
  t: Text;
  onSelect: (m: CatalogModel) => void;
}) {
  const [search, searchFor] = useState("");
  const view = account.catalog;
  const q = search.trim().toLowerCase();
  const options =
    view.state === "ready"
      ? view.value.models.filter(
          (x) =>
            x.label.toLowerCase().includes(q) || x.id.toLowerCase().includes(q),
        )
      : [];
  return (
    <section
      className="account-models"
      aria-label={t("Account model catalog", "Каталог моделей аккаунта")}
    >
      {view.state === "off" && (
        <p>
          {t(
            "No native Account catalog is connected.",
            "Каталог моделей аккаунта не подключён.",
          )}
        </p>
      )}
      {view.state === "loading" && (
        <p role="status">
          {t("Loading the Account catalog…", "Загружаем каталог аккаунта…")}
        </p>
      )}
      {view.state === "unavailable" && (
        <p role="status">
          {t(
            "The Account catalog is unavailable. No substitute models are shown.",
            "Каталог аккаунта недоступен. Подставных моделей нет.",
          )}
        </p>
      )}
      {view.state === "ready" && (
        <>
          <label>
            {t("Search models", "Искать модели")}
            <input
              type="search"
              data-initial
              value={search}
              onChange={(e) => searchFor(e.target.value)}
            />
          </label>
          <p className="muted">
            {t(
              "Text models from Account. This catalog is read-only on Desktop; it is not a quote and reasoning is set by Account.",
              "Текстовые модели из аккаунта. Каталог на компьютере доступен только для просмотра: он не гарантирует цену запроса, а режим рассуждения определяет аккаунт.",
            )}
          </p>
          {options.length ? (
            options.map((m) => (
              <button
                className="catalogrow"
                key={m.id}
                onClick={() => onSelect(m)}
                aria-pressed={account.selection === m.id}
              >
                <span>
                  {m.label} <small>{m.id}</small>
                </span>
                <small>
                  {t("Base credits: ", "Базовые кредиты: ")}
                  {m.creditCost}
                </small>
              </button>
            ))
          ) : (
            <p role="status">
              {q
                ? t("No models match your search.", "Нет моделей по запросу.")
                : t(
                    "No text models are available to this account.",
                    "Текстовые модели для этого аккаунта недоступны.",
                  )}
            </p>
          )}
        </>
      )}
      <div className="chips">
        <button
          disabled={
            account.status?.state !== "signed-in" ||
            account.busy ||
            view.state === "loading"
          }
          onClick={account.refreshCatalog}
        >
          {t("Refresh catalog", "Обновить каталог")}
        </button>
        <OfficialWeb account={account} t={t} destination="chat" />
      </div>
    </section>
  );
}
