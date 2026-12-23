import { useState } from "react";
import logo from "../../../web/public/images/logo.svg";
import { api } from "./api";
import type { Account } from "./contracts";
import { Folds } from "./Folds";
import { usePreferences } from "./preferences-context";
import { Button, useFeedback } from "./ui";

export function SignIn({
  account,
  onChange,
}: {
  account: Account;
  onChange: (account: Account) => void;
}) {
  const { t, explain } = usePreferences();
  const { notify } = useFeedback();
  const [busy, setBusy] = useState(false);
  const act = (action: "begin" | "cancel" | "logout" | "status") => {
    setBusy(true);
    void api
      .account(action)
      .then(onChange)
      .catch((error: unknown) => notify(explain(error), { tone: "error" }))
      .finally(() => setBusy(false));
  };
  const waiting = account.state === "awaiting-browser";
  const offline = account.state === "offline";
  const outdated = account.state === "signed-in" && !account.workspace;
  const blocked = account.state === "unavailable" && !account.canSignIn;
  const code = account.verificationCode;
  return (
    <main className="gx-sign-in">
      <Folds active={waiting} />
      <img src={logo} alt="Genyxo" />
      {waiting ? (
        <div key="waiting">
          <h1>{t("Continue in the browser", "Продолжите в браузере")}</h1>
          <p>
            {t(
              "Check that the browser shows the same code.",
              "Проверьте, что в браузере тот же код.",
            )}
          </p>
          {code && (
            <output className="gx-code-number">
              {code.slice(0, 4)} {code.slice(4)}
            </output>
          )}
          <Button busy={busy} onClick={() => act("cancel")}>
            {t("Cancel", "Отмена")}
          </Button>
        </div>
      ) : offline ? (
        <div key="offline">
          <h1>{t("No connection", "Нет связи")}</h1>
          <p>
            {t(
              "Your sign-in is saved. Genyxo will open once the internet is back.",
              "Вход сохранён. Genyxo откроется, когда появится интернет.",
            )}
          </p>
          <Button
            tone="primary"
            busy={busy}
            onClick={() => act("status")}
          >
            {t("Try again", "Повторить")}
          </Button>
        </div>
      ) : (
        <div key="sign-in">
          <h1>
            {outdated
              ? t("Sign in again", "Войдите ещё раз")
              : t("Welcome to Genyxo", "Добро пожаловать в Genyxo")}
          </h1>
          <p>
            {outdated
              ? t(
                  "The app needs updated access to your chats.",
                  "Приложению нужен обновлённый доступ к чатам.",
                )
              : blocked
                ? t(
                    "Sign-in is unavailable right now. Try again in a minute.",
                    "Вход сейчас недоступен. Повторите через минуту.",
                  )
                : t(
                    "Your chats and projects are already here.",
                    "Ваши чаты и проекты уже здесь.",
                  )}
          </p>
          <Button
            tone="primary"
            busy={busy}
            onClick={() =>
              act(outdated ? "logout" : blocked ? "status" : "begin")
            }
          >
            {blocked
              ? t("Try again", "Повторить")
              : t("Sign in", "Войти")}
          </Button>
        </div>
      )}
    </main>
  );
}
