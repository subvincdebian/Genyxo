import { useCallback, useMemo, useState } from "react";
import type { UsageReport } from "../account-records";
import { useWorkspace } from "../app-context";
import { usePreferences } from "../preferences-context";
import { Segments } from "../ui";
import { useRemote } from "../use-remote";
import { Bars } from "./Bars";
import { DateRange } from "./Data";
import { Loaded, Section, Select, Setting } from "./parts";
import { Records, type Column } from "./Records";
import { daysAgo, forecast, loadUsage } from "./usage-data";

type ModelRow = UsageReport["models"][number];
type ProjectRow = UsageReport["projects"][number];
type DayRow = UsageReport["days"][number];
const modelKey = (item: ModelRow) => item.name;
const projectKey = (item: ProjectRow) => String(item.id);
const dayRowKey = (item: DayRow) => item.date;

export function UsageTab() {
  const { t, locale } = usePreferences();
  const { credits, models } = useWorkspace();
  const [period, setPeriod] = useState<"7" | "30" | "90" | "own">("30");
  const [ownFrom, setFrom] = useState(() => daysAgo(29));
  const [ownTo, setTo] = useState(() => daysAgo(0));
  const [model, setModel] = useState("");
  const from = period === "own" ? ownFrom : daysAgo(Number(period) - 1);
  const to = period === "own" ? ownTo : daysAgo(0);
  const load = useCallback(() => loadUsage(from, to, model), [from, model, to]);
  const source = useRemote(load);
  const number = useCallback(
    (value: number) =>
      value.toLocaleString(locale, { maximumFractionDigits: 1 }),
    [locale],
  );
  const dayName = useCallback(
    (date: string) =>
      new Date(`${date}T00:00:00Z`).toLocaleDateString(locale, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }),
    [locale],
  );
  const creditsLabel = t("Credits", "Кредиты");
  const requests = t("Requests", "Запросы");
  const modelColumns = useMemo<readonly Column<ModelRow>[]>(
    () => [
      {
        id: "name",
        label: t("Model", "Модель"),
        value: (item) => item.name,
        fixed: true,
      },
      {
        id: "requests",
        label: requests,
        value: (item) => item.requests,
        show: (item) => number(item.requests),
        end: true,
      },
      {
        id: "credits",
        label: creditsLabel,
        value: (item) => item.credits,
        show: (item) => number(item.credits),
        end: true,
      },
    ],
    [creditsLabel, number, requests, t],
  );
  const projectColumns = useMemo<readonly Column<ProjectRow>[]>(
    () => [
      {
        id: "name",
        label: t("Project", "Проект"),
        value: (item) => item.name ?? t("Without a project", "Без проекта"),
        fixed: true,
      },
      {
        id: "answers",
        label: t("Answers", "Ответы"),
        value: (item) => item.answers,
        show: (item) => number(item.answers),
        end: true,
      },
    ],
    [number, t],
  );
  const dayColumns = useMemo<readonly Column<DayRow>[]>(
    () => [
      {
        id: "date",
        label: t("Day", "День"),
        value: (item) => item.date,
        show: (item) => dayName(item.date),
        fixed: true,
      },
      {
        id: "credits",
        label: creditsLabel,
        value: (item) => item.credits,
        show: (item) => number(item.credits),
        end: true,
      },
    ],
    [creditsLabel, dayName, number, t],
  );
  const names = useMemo(
    () => [
      ...new Set([
        ...(source.data?.models.map(({ name }) => name) ?? []),
        ...(models?.items.map(({ id }) => id) ?? []),
        ...(model ? [model] : []),
      ]),
    ],
    [model, models, source.data],
  );
  const change = (now: number, before: number) => {
    if (!before) return null;
    const share = Math.round(((now - before) / before) * 100);
    return (
      <dd className="gx-stats-note">
        <small>
          {share.toLocaleString(locale, { signDisplay: "exceptZero" })}%{" "}
          {t("to the previous period", "к прошлому периоду")}
        </small>
      </dd>
    );
  };
  const periods = t("Period", "Период");
  const modelLabel = t("Model", "Модель");
  return (
    <>
      <div className="gx-set-actions" data-setting="usage">
        <Segments
          label={periods}
          value={period}
          onChange={setPeriod}
          options={[
            ...(["7", "30", "90"] as const).map((id) => ({
              id,
              label: t(`${id} days`, `${id} дней`),
            })),
            { id: "own" as const, label: t("Dates", "Даты") },
          ]}
        />
        <Select
          label={modelLabel}
          value={model}
          onChange={setModel}
          options={[
            { id: "", label: t("All models", "Все модели") },
            ...names.map((id) => ({
              id,
              label: models?.items.find((item) => item.id === id)?.label ?? id,
            })),
          ]}
        />
      </div>
      {period === "own" && (
        <Setting label={t("From and to", "С какого по какое")}>
          <DateRange
            from={ownFrom}
            to={ownTo}
            onFrom={(value) => value && setFrom(value)}
            onTo={(value) => value && setTo(value)}
          />
        </Setting>
      )}
      <Loaded source={source} rows={6}>
        {(data) => {
          const left = credits === null ? null : forecast(data.days, credits);
          return (
            <div className="gx-stack" aria-busy={source.loading}>
              <dl className="gx-stats">
                <div>
                  <dt>{t("Credits left", "Осталось кредитов")}</dt>
                  <dd className="gx-secret">
                    {credits === null ? "—" : number(credits)}
                  </dd>
                  {left !== null && (
                    <dd className="gx-stats-note">
                      <small>
                        {left > 365
                          ? t(
                              "Enough for over a year",
                              "Хватит больше чем на год",
                            )
                          : t(
                              `At this pace, enough for ${left} days`,
                              `При таком темпе хватит на ${left} дн.`,
                            )}
                      </small>
                    </dd>
                  )}
                </div>
                <div>
                  <dt>{t("Spent", "Потрачено")}</dt>
                  <dd>{number(data.totalCredits)}</dd>
                  {change(data.totalCredits, data.previousCredits)}
                </div>
                <div>
                  <dt>{t("Requests", "Запросов")}</dt>
                  <dd>{number(data.requests)}</dd>
                  {change(data.requests, data.previousRequests)}
                </div>
              </dl>
              {!data.full && (
                <p className="gx-set-note" role="status">
                  {t(
                    "Exact dates, projects and comparison will appear after the server is updated.",
                    "Точные даты, проекты и сравнение появятся после обновления сервера.",
                  )}
                </p>
              )}
              <Bars
                label={t(
                  `Credits by day, ${number(data.totalCredits)} in total`,
                  `Кредиты по дням, всего ${number(data.totalCredits)}`,
                )}
                items={data.days.map((day) => ({
                  id: day.date,
                  name: dayName(day.date),
                  text: number(day.credits),
                  value: day.credits,
                }))}
              />
              <Section title={t("By model", "По моделям")}>
                <Records
                  id="usage-models"
                  label={t("By model", "По моделям")}
                  items={data.models}
                  keyOf={modelKey}
                  nameOf={modelKey}
                  columns={modelColumns}
                  initial={{ sort: "credits", down: true }}
                  exportName="genyxo-models"
                  empty={t(
                    "Nothing was spent in this period",
                    "За этот период ничего не потрачено",
                  )}
                />
              </Section>
              {data.projects.length > 0 && (
                <Section title={t("By project", "По проектам")}>
                  <Records
                    id="usage-projects"
                    label={t("By project", "По проектам")}
                    items={data.projects}
                    keyOf={projectKey}
                    nameOf={(item) => item.name ?? ""}
                    columns={projectColumns}
                    initial={{ sort: "answers", down: true }}
                    exportName="genyxo-projects"
                    empty=""
                  />
                </Section>
              )}
              {data.totalCredits > 0 && (
                <Section title={t("By day", "По дням")}>
                  <Records
                    id="usage-days"
                    label={t("By day", "По дням")}
                    items={data.days}
                    keyOf={dayRowKey}
                    nameOf={(item) => dayName(item.date)}
                    columns={dayColumns}
                    initial={{ sort: "date", down: true }}
                    exportName="genyxo-days"
                    empty=""
                  />
                </Section>
              )}
            </div>
          );
        }}
      </Loaded>
    </>
  );
}
