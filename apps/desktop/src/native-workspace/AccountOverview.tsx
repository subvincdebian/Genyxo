import { useEffect, useState, type ReactNode } from "react";
import type { Text } from "../p02/preferences";
import {
  dailyCsv,
  periods,
  type Period,
  type ProtectedRead,
  type Usage,
} from "./account-data";
import { nativeWorkspace } from "./bridge";
import { ProfileNameEditor } from "./ProfileNameEditor";
import { WorkspaceSkeleton } from "./WorkspaceSkeleton";
import "./account-overview.css";

type View<T> = ProtectedRead<T> | { state: "loading" | "error" | "cleared" };

function useProtectedRead<T>(load: () => Promise<ProtectedRead<T>>) {
  const [state, setState] = useState<View<T>>({ state: "loading" });
  const [revision, retry] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ state: "loading" });
    const clear = () => {
      live = false;
      setState({ state: "cleared" });
    };
    const timeout = window.setTimeout(clear, 60_000);
    window.addEventListener("blur", clear);
    void load().then(
      (reply) => {
        if (live) setState(reply);
      },
      () => {
        if (live) setState({ state: "error" });
      },
    );
    return () => {
      live = false;
      window.clearTimeout(timeout);
      window.removeEventListener("blur", clear);
    };
  }, [revision, load]);
  return { state, reload: () => retry((n) => n + 1) };
}

function Status<T>({
  view,
  reload,
  t,
  children,
}: {
  view: View<T>;
  reload: () => void;
  t: Text;
  children: (data: T) => ReactNode;
}) {
  if (view.state === "ready") return children(view.data);
  const status =
    view.state === "consentRequired"
      ? t(
          "This session doesn’t have access. To grant access, sign out, sign in again, and select the matching permission on the Genyxo confirmation page.",
          "У этого сеанса нет разрешения. Чтобы его выдать, выйдите, войдите снова и выберите нужное разрешение на странице подтверждения Genyxo.",
        )
      : view.state === "cleared"
        ? t("The private view was cleared.", "Личные данные скрыты.")
        : view.state === "loading"
          ? t("Loading Account data…", "Загружаем данные аккаунта…")
          : t(
              "Account data is unavailable. No saved values are shown.",
              "Данные аккаунта недоступны. Сохранённые значения не показаны.",
            );
  return (
    <div aria-busy={view.state === "loading"}>
      {view.state === "loading" && <WorkspaceSkeleton shape="account" />}
      <p className="muted" role="status">
        {status}
      </p>
      {(view.state === "error" || view.state === "cleared") && (
        <button type="button" className="native-secondary" onClick={reload}>
          {t("Reload Account data", "Загрузить данные снова")}
        </button>
      )}
    </div>
  );
}

export function ProfileCard({ t }: { t: Text }) {
  const { state, reload } = useProtectedRead(nativeWorkspace.profile);
  return (
    <section
      className="native-account-data"
      aria-label={t("Profile", "Профиль")}
    >
      <h3>{t("Profile", "Профиль")}</h3>
      <Status view={state} reload={reload} t={t}>
        {(profile) => <ProfileNameEditor profile={profile} t={t} />}
      </Status>
    </section>
  );
}

const usageLoad = {
  7: () => nativeWorkspace.usage(7),
  30: () => nativeWorkspace.usage(30),
  90: () => nativeWorkspace.usage(90),
};
export function UsagePanel({
  t,
  signedIn,
  balanceOnly = false,
}: {
  t: Text;
  signedIn: boolean;
  balanceOnly?: boolean;
}) {
  const [period, setPeriod] = useState<Period>(30);
  if (!signedIn)
    return (
      <p className="muted">
        {t(
          balanceOnly
            ? "Sign in under Account to see your credit balance."
            : "Sign in under Account to see your own totals.",
          balanceOnly
            ? "Войдите в разделе «Аккаунт», чтобы увидеть баланс кредитов."
            : "Войдите в разделе «Аккаунт», чтобы увидеть свою статистику.",
        )}
      </p>
    );
  return (
    <section
      className="native-account-data"
      aria-label={
        balanceOnly
          ? t("Account balance", "Баланс аккаунта")
          : t("Account usage", "Статистика аккаунта")
      }
    >
      {!balanceOnly && (
        <div
          className="native-account-data-periods"
          role="group"
          aria-label={t("Reporting period", "Период отчёта")}
        >
          {periods.map((days) => (
            <button
              type="button"
              key={days}
              className="native-secondary"
              aria-pressed={period === days}
              onClick={() => setPeriod(days)}
            >
              {t(`${days} days`, `${days} дн.`)}
            </button>
          ))}
        </div>
      )}
      <UsageData key={period} period={period} t={t} balanceOnly={balanceOnly} />
    </section>
  );
}

function UsageData({
  period,
  t,
  balanceOnly,
}: {
  period: Period;
  t: Text;
  balanceOnly: boolean;
}) {
  const { state, reload } = useProtectedRead(usageLoad[period]);
  const n = new Intl.NumberFormat(t("en", "ru"), { maximumFractionDigits: 2 });
  return (
    <Status view={state} reload={reload} t={t}>
      {(usage) => {
        if (balanceOnly)
          return (
            <>
              <h3>{t("Available credits", "Доступные кредиты")}</h3>
              <output className="native-account-credit-total">
                {n.format(usage.creditsBalance)}
              </output>
              <p className="muted">
                {t(
                  "This is the Account balance. Payments and transaction history are not available in Desktop.",
                  "Это баланс аккаунта. Платежи и история операций в Desktop недоступны.",
                )}
              </p>
            </>
          );
        return <UsageResults data={usage} t={t} />;
      }}
    </Status>
  );
}

function downloadDaily(data: Usage) {
  const url = URL.createObjectURL(
    new Blob([dailyCsv(data)], { type: "text/csv;charset=utf-8" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `genyxo-usage-${data.days.at(-1)?.date}-${data.period}d.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function UsageResults({ data, t }: { data: Usage; t: Text }) {
  const [metric, setMetric] = useState<"credits" | "requests">(
    data.totalCredits ? "credits" : "requests",
  );
  const n = new Intl.NumberFormat(t("en", "ru"), { maximumFractionDigits: 2 });
  const max = Math.max(1, ...data.days.map((day) => day[metric]));
  const points = data.days
    .map(
      (day, i) =>
        `${8 + (484 * i) / (data.days.length - 1)},${85 - 77 * (day[metric] / max)}`,
    )
    .join(" ");
  return (
    <>
      <dl className="native-account-data-dl native-account-data-metrics">
        <div>
          <dt>{t("Credits used", "Потрачено кредитов")}</dt>
          <dd>{n.format(data.totalCredits)}</dd>
        </div>
        <div>
          <dt>{t("AI requests", "Запросы к ИИ")}</dt>
          <dd>{n.format(data.requests)}</dd>
        </div>
        <div>
          <dt>{t("Available credits", "Доступные кредиты")}</dt>
          <dd>{n.format(data.creditsBalance)}</dd>
        </div>
      </dl>
      <h3>{t("Daily activity", "Активность по дням")} · UTC</h3>
      <div
        className="native-account-data-periods"
        role="group"
        aria-label={t("Chart metric", "Показатель графика")}
      >
        <button
          type="button"
          className="native-secondary"
          aria-pressed={metric === "credits"}
          onClick={() => setMetric("credits")}
        >
          {t("Credits", "Кредиты")}
        </button>
        <button
          type="button"
          className="native-secondary"
          aria-pressed={metric === "requests"}
          onClick={() => setMetric("requests")}
        >
          {t("Requests", "Запросы")}
        </button>
        <button
          type="button"
          className="native-secondary"
          onClick={() => downloadDaily(data)}
        >
          {t("Export CSV", "Экспорт CSV")}
        </button>
      </div>
      {!data.requests && !data.totalCredits && (
        <p role="status">
          {t(
            "No recorded activity in this period.",
            "За этот период активность не зафиксирована.",
          )}
        </p>
      )}
      <svg
        viewBox="0 0 500 95"
        className="native-account-data-chart"
        aria-hidden="true"
      >
        <path d="M 8,85 H 492" />
        <polyline points={points} />
      </svg>
      <details>
        <summary>{t("Daily table", "Таблица по дням")}</summary>
        <div className="native-account-data-scroll">
          <table>
            <caption>
              {t("Daily activity in UTC", "Активность по дням, UTC")}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t("Date", "Дата")}</th>
                <th scope="col">{t("Credits", "Кредиты")}</th>
                <th scope="col">{t("Requests", "Запросы")}</th>
              </tr>
            </thead>
            <tbody>
              {data.days.map((day) => (
                <tr key={day.date}>
                  <th scope="row">
                    <time dateTime={day.date}>{day.date}</time>
                  </th>
                  <td>{n.format(day.credits)}</td>
                  <td>{n.format(day.requests)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <h3>{t("Usage by model", "Статистика по моделям")}</h3>
      <p className="muted">
        {t(
          "Up to 64 leading models by completed charges.",
          "До 64 моделей с наибольшими завершёнными списаниями.",
        )}
      </p>
      {!data.models.length ? (
        <p>
          {t(
            "No models recorded in this period.",
            "В этом периоде нет данных по моделям.",
          )}
        </p>
      ) : (
        <div className="native-account-data-scroll">
          <table>
            <caption>{t("Usage by model", "Статистика по моделям")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("Model", "Модель")}</th>
                <th scope="col">{t("Credits", "Кредиты")}</th>
                <th scope="col">{t("Requests", "Запросы")}</th>
              </tr>
            </thead>
            <tbody>
              {data.models.map((model) => (
                <tr key={model.name}>
                  <th dir="auto" scope="row">
                    {model.name}
                  </th>
                  <td>{n.format(model.credits)}</td>
                  <td>{n.format(model.requests)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
