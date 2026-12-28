"use client";
import { useState } from "react";
import { CHAT_MODELS } from "@/entities/chat-model";
import { ownModelName } from "@/entities/own-keys";
import {
  changePersonal,
  LOW_CREDITS,
  usePersonal,
} from "@/shared/lib/personal-settings";
import { AnimatedNumber } from "@/shared/ui/AnimatedNumber";
import { ModelLogo } from "@/shared/ui/ModelLogo";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { Select } from "@/shared/ui/Select";
import { hasLists, useAccountResource, type Account } from "../model/account";
import { forecast, type UsageReport } from "../model/account-data";
import { dayKey, fill } from "../model/files";
import { Row, Section, State, useAccountText } from "./account-ui";
import { UsageChart } from "./AccountActivity";
import { DateRange } from "./list-parts";
import { RecordList } from "./RecordList";
import page from "./ProfilePage.module.css";
import styles from "./RecordList.module.css";

const DAY = 86_400_000;
const utcDay = (back: number) =>
  new Date(Date.now() - back * DAY).toISOString().slice(0, 10);

export function AccountUsage({ account }: { account: Account }) {
  const { text, lang } = useAccountText();
  const { lowCredits } = usePersonal();
  const [period, setPeriod] = useState("30");
  const [own, setOwn] = useState(() => ({
    from: dayKey(new Date(Date.now() - 29 * DAY)),
    to: dayKey(new Date()),
  }));
  const [model, setModel] = useState("");
  const { from, to } =
    period === "own"
      ? own
      : { from: utcDay(Number(period) - 1), to: utcDay(0) };
  const usage = useAccountResource<UsageReport>(
    `profile/data/usage?${new URLSearchParams({ from, to, ...(model ? { model } : {}) })}`,
    hasLists("days", "models", "projects"),
  );
  const number = (value: number) =>
    new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(value);
  const day = (value: string) =>
    new Date(`${value}T00:00:00Z`).toLocaleDateString(lang, {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  const names = [
    ...new Set([
      ...(usage.data?.models.map(({ name }) => name) ?? []),
      ...CHAT_MODELS.filter(({ id }) => id !== "auto").map(({ id }) => id),
      ...(model ? [model] : []),
    ]),
  ];
  const change = (now: number, before: number) =>
    before > 0 && (
      <small className={styles.note}>
        {Math.round(((now - before) / before) * 100).toLocaleString(lang, {
          signDisplay: "exceptZero",
        })}
        % {text("usage_compare", "to the previous period")}
      </small>
    );
  const credits = Number(account.credits);
  const left = usage.data && !model ? forecast(usage.data.days, credits) : null;
  const periodLabel = text("last_period", "Reporting period");
  const modelLabel = text("list_model", "Model");
  const creditsLabel = text("credits", "Credits");
  const requestsLabel = text("ai_requests", "AI requests");
  const low = text("low_credits", "Warn about a low balance");
  const empty = (
    <p>{text("usage_empty", "Nothing was spent in this period.")}</p>
  );
  return (
    <>
      <div className={page.activityToolbar}>
        <SegmentedControl
          label={periodLabel}
          value={period}
          onChange={setPeriod}
          options={[
            ...["7", "30", "90"].map((value) => ({
              value,
              label: `${value} ${text("day_abbr", "d")}`,
            })),
            { value: "own", label: text("period_dates", "Dates") },
          ]}
        />
        <Select
          aria-label={modelLabel}
          value={model}
          onChange={(event) => setModel(event.target.value)}
        >
          <option value="">{text("all_models", "All models")}</option>
          {names.map((id) => (
            <option key={id} value={id}>
              {CHAT_MODELS.find((item) => item.id === id)?.label ?? ownModelName(id)}
            </option>
          ))}
        </Select>
      </div>
      {period === "own" && (
        <DateRange
          from={own.from}
          to={own.to}
          onChange={(start, end) => setOwn({ from: start, to: end })}
        />
      )}
      <State loading={usage.loading} error={usage.error} retry={usage.refresh}>
        {usage.data && (
          <>
            <div className={page.usageStats}>
              <div>
                <span>{text("credits_used", "Credits used")}</span>
                <strong>
                  <AnimatedNumber
                    value={usage.data.totalCredits}
                    locale={lang}
                  />
                </strong>
                {change(usage.data.totalCredits, usage.data.previousCredits)}
              </div>
              <div>
                <span>{requestsLabel}</span>
                <strong>
                  <AnimatedNumber value={usage.data.requests} locale={lang} />
                </strong>
                {change(usage.data.requests, usage.data.previousRequests)}
              </div>
              <div>
                <span>{text("remaining_balance", "Available now")}</span>
                <strong>
                  <AnimatedNumber value={credits} locale={lang} />
                </strong>
                {left !== null && (
                  <small className={styles.note}>
                    {left > 365
                      ? text("usage_year", "Enough for over a year")
                      : fill(
                          text(
                            "usage_forecast",
                            "At this pace, enough for {days} days",
                          ),
                          { days: left },
                        )}
                  </small>
                )}
              </div>
            </div>
            <Section
              title={text("credit_usage", "Credit usage")}
              description={text(
                "usage_timezone",
                "Daily activity, shown in UTC.",
              )}
            >
              <div className={page.group}>
                {usage.data.requests ? (
                  <UsageChart
                    key={`${from}:${to}:${model}`}
                    usage={usage.data}
                  />
                ) : (
                  <State
                    empty={text(
                      "no_usage",
                      "No activity in this period. Start a conversation to see your activity.",
                    )}
                  />
                )}
              </div>
            </Section>
            <Section title={text("model_usage", "Usage by model")}>
              <RecordList
                id="usage-models"
                label={text("model_usage", "Usage by model")}
                items={usage.data.models}
                keyOf={(item) => item.name}
                nameOf={(item) => item.name}
                columns={[
                  {
                    id: "name",
                    label: modelLabel,
                    value: (item) => item.name,
                    show: (item) => (
                      <span className={styles.cell}>
                        <ModelLogo model={item.name} />
                        <span>{item.name}</span>
                      </span>
                    ),
                    fixed: true,
                  },
                  {
                    id: "requests",
                    label: requestsLabel,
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
                ]}
                initial={{ sort: "credits", down: true }}
                exportName="genyxo-models"
                empty={empty}
              />
            </Section>
            {usage.data.projects.length > 0 && (
              <Section title={text("project_usage", "Usage by project")}>
                <RecordList
                  id="usage-projects"
                  label={text("project_usage", "Usage by project")}
                  items={usage.data.projects}
                  keyOf={(item) => String(item.id)}
                  nameOf={(item) =>
                    item.name ?? text("no_project", "Without a project")
                  }
                  columns={[
                    {
                      id: "name",
                      label: text("list_project", "Project"),
                      value: (item) =>
                        item.name ?? text("no_project", "Without a project"),
                      fixed: true,
                    },
                    {
                      id: "answers",
                      label: text("answers", "Answers"),
                      value: (item) => item.answers,
                      show: (item) => number(item.answers),
                      end: true,
                    },
                  ]}
                  initial={{ sort: "answers", down: true }}
                  exportName="genyxo-projects"
                  empty={empty}
                />
              </Section>
            )}
            <Section title={text("usage_days", "Usage by day")}>
              <RecordList
                id="usage-days"
                label={text("usage_days", "Usage by day")}
                items={usage.data.days.filter(({ requests }) => requests > 0)}
                keyOf={(item) => item.date}
                nameOf={(item) => day(item.date)}
                columns={[
                  {
                    id: "date",
                    label: text("date", "Date"),
                    value: (item) => item.date,
                    show: (item) => day(item.date),
                    fixed: true,
                  },
                  {
                    id: "requests",
                    label: requestsLabel,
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
                ]}
                initial={{ sort: "date", down: true }}
                exportName="genyxo-usage"
                empty={empty}
              />
            </Section>
          </>
        )}
      </State>
      <div className={page.group}>
        <Row
          title={low}
          description={text(
            "low_credits_help",
            "A short note while you work in Genyxo.",
          )}
        >
          <Select
            aria-label={low}
            value={String(lowCredits)}
            onChange={(event) =>
              changePersonal({ lowCredits: Number(event.target.value) })
            }
          >
            {LOW_CREDITS.map((mark) => (
              <option key={mark} value={String(mark)}>
                {mark
                  ? fill(text("low_below", "Below {count}"), { count: mark })
                  : text("channel_off", "Off")}
              </option>
            ))}
          </Select>
        </Row>
      </div>
    </>
  );
}
