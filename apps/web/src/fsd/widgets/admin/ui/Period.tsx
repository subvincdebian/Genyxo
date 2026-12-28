"use client";
import { useState } from "react";
import {
  Button,
  PERIODS,
  staffDownload,
  useFormat,
  usePeriod,
  useStaff,
  useStaffAction,
  useWords,
  withQuery,
  type Report,
} from "@/features/admin";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import { PageHead } from "./States";
import styles from "./portal.module.css";

function PeriodPicker() {
  const w = useWords();
  const period = usePeriod();
  const [own, setOwn] = useState(period.custom);
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to || today);
  return (
    <div className={styles.period}>
      <SegmentedControl
        label={w("period")}
        value={own ? "own" : period.days}
        options={[
          ...PERIODS.map((value) => ({ value, label: w(`period_${value}`) })),
          { value: "own", label: w("period_own") },
        ]}
        onChange={(value) => {
          setOwn(value === "own");
          if (value !== "own")
            period.change({ days: value, from: "", to: "" });
        }}
      />
      {own && (
        <form
          className={styles.ownPeriod}
          onSubmit={(event) => {
            event.preventDefault();
            period.change({ days: "", from, to });
          }}
        >
          <input
            type="date"
            required
            aria-label={w("from")}
            value={from}
            max={to || today}
            onChange={(event) => setFrom(event.target.value)}
          />
          <input
            type="date"
            required
            aria-label={w("to")}
            value={to}
            min={from}
            max={today}
            onChange={(event) => setTo(event.target.value)}
          />
          <Button type="submit">{w("show")}</Button>
        </form>
      )}
    </div>
  );
}

export function ReportHead({
  title,
  report,
  file,
  needs,
}: {
  title: string;
  report?: Report;
  file: string;
  needs: string;
}) {
  const w = useWords();
  const format = useFormat();
  const period = usePeriod();
  const { can } = useStaff();
  const { act, busy } = useStaffAction();
  return (
    <>
      <PageHead
        title={title}
        note={
          report &&
          w("period_note", {
            from: format.longDay(report.period.from),
            to: format.longDay(report.period.to),
            time: format.time(report.updatedAt),
          })
        }
      >
        <PeriodPicker />
        {can(needs) && (
          <Button
            busy={busy !== null}
            onClick={() =>
              void act("file", async () => {
                await staffDownload(
                  withQuery(`metrics/${file}/export`, period.query),
                  `${file}.csv`,
                );
                return true;
              })
            }
          >
            CSV
          </Button>
        )}
      </PageHead>
      {report && <Since report={report} />}
    </>
  );
}

export function Since({ report }: { report: Report }) {
  const w = useWords();
  const format = useFormat();
  const { activity, aiCost } = report.since;
  return (
    <p className={styles.since}>
      {activity
        ? w("since_activity", { date: format.longDay(activity) })
        : w("since_activity_none")}{" "}
      {aiCost
        ? w("since_cost", { date: format.longDay(aiCost) })
        : w("since_cost_none")}
    </p>
  );
}
