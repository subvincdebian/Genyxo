"use client";
import { useMemo } from "react";
import {
  useFilters,
  useFormat,
  useStaffQuery,
  useWords,
  withQuery,
  type BoardReport,
} from "@/features/admin";
import {
  Cohorts,
  Loaded,
  Metrics,
  PageHead,
  Panel,
  portalStyles as styles,
  Since,
  TrendChart,
} from "@/widgets/admin";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";

const KEYS = ["days"] as const;
const DAYS = ["28", "90", "365"] as const;

function Charts({ report }: { report: BoardReport }) {
  const w = useWords();
  const { days, series } = report;
  const active = useMemo(
    () => [{ label: w("m_mau"), values: series.mau }],
    [series, w],
  );
  const added = useMemo(
    () => ({
      weeks: series.newUsers.map(({ week }) => week),
      lines: [
        {
          label: w("m_newUsers"),
          values: series.newUsers.map(({ value }) => value),
        },
      ],
    }),
    [series, w],
  );
  const net = useMemo(
    () => ({
      weeks: (series.net ?? []).map(({ week }) => week),
      lines: [
        {
          label: w("m_net"),
          values: (series.net ?? []).map(({ value }) => value),
        },
      ],
    }),
    [series, w],
  );
  return (
    <>
      <TrendChart
        title={w("m_mau")}
        help={w("h_mau")}
        days={days}
        series={active}
      />
      <div className={styles.grid}>
        <TrendChart
          title={w("new_by_week")}
          help={w("h_newUsers")}
          days={added.weeks}
          series={added.lines}
          kind="bar"
        />
        <TrendChart
          title={w("net_by_week")}
          help={w("h_net")}
          days={net.weeks}
          series={net.lines}
          unit="money"
          kind="bar"
        />
      </div>
    </>
  );
}

export function Board() {
  const w = useWords();
  const format = useFormat();
  const { values, change } = useFilters(KEYS);
  const days = (DAYS as readonly string[]).includes(values.days)
    ? values.days
    : "90";
  const report = useStaffQuery<BoardReport>(
    withQuery("metrics/board", { days }),
  );
  return (
    <>
      <PageHead
        title={w("nav_board")}
        note={
          report.data &&
          w("period_note", {
            from: format.longDay(report.data.period.from),
            to: format.longDay(report.data.period.to),
            time: format.time(report.data.updatedAt),
          })
        }
      >
        <SegmentedControl
          label={w("period")}
          value={days}
          options={DAYS.map((value) => ({
            value,
            label: w(`period_${value}`),
          }))}
          onChange={(value) => change({ days: value })}
        />
      </PageHead>
      <Loaded query={report}>
        {(data) => (
          <>
            <Since report={data} />
            <Metrics
              lead
              totals={data.totals}
              names={["mau", "newUsers", "net", "margin"]}
            />
            <Charts report={data} />
            <Metrics
              totals={data.totals}
              names={[
                "dau",
                "wau",
                "stickiness",
                "activation",
                "payingUsers",
                "conversion",
                "revenue",
                "aiCost",
              ]}
            />
            <Panel title={w("cohorts")} note={w("h_cohorts")}>
              <Cohorts rows={data.cohorts} shares />
            </Panel>
            <p className={styles.since}>{w("small_groups")}</p>
          </>
        )}
      </Loaded>
    </>
  );
}
