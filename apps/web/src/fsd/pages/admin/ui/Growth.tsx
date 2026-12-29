"use client";
import { useMemo } from "react";
import {
  useFormat,
  usePeriod,
  useStaffQuery,
  useWords,
  withQuery,
  type GrowthReport,
} from "@/features/admin";
import {
  Cohorts,
  Facts,
  Loaded,
  Metrics,
  Panel,
  portalStyles as styles,
  Ranking,
  ReportHead,
  TrendChart,
} from "@/widgets/admin";

function Charts({ report }: { report: GrowthReport }) {
  const w = useWords();
  const { days, series } = report;
  const added = useMemo(
    () => [
      { label: w("m_newUsers"), values: series.newUsers },
      { label: w("activated_people"), values: series.activated },
    ],
    [series, w],
  );
  const surfaces = useMemo(
    () => [
      { label: w("surface_web"), values: series.web },
      { label: w("surface_desktop"), values: series.desktop },
      { label: w("surface_api"), values: series.api },
    ],
    [series, w],
  );
  return (
    <div className={styles.grid}>
      <TrendChart
        title={w("new_and_active")}
        help={w("h_activation")}
        days={days}
        series={added}
        kind="bar"
      />
      <TrendChart
        title={w("surfaces")}
        help={w("h_surfaces")}
        days={days}
        series={surfaces}
      />
    </div>
  );
}

export function Growth() {
  const w = useWords();
  const format = useFormat();
  const period = usePeriod();
  const report = useStaffQuery<GrowthReport>(
    withQuery("metrics/growth", period.query),
  );
  return (
    <>
      <ReportHead
        title={w("nav_growth")}
        report={report.data}
        file="growth"
        needs="metrics.export"
      />
      <Loaded query={report}>
        {(data) => (
          <>
            <Metrics
              totals={data.totals}
              names={[
                "newUsers",
                "activation",
                "dau",
                "wau",
                "mau",
                "stickiness",
                "referred",
              ]}
            />
            <Charts report={data} />
            <Panel title={w("cohorts")} note={w("h_cohorts")}>
              <Cohorts rows={data.cohorts} />
            </Panel>
            <div className={styles.grid}>
              <Panel title={w("funnel")} note={w("h_funnel")}>
                <Ranking
                  rows={data.funnel.map(({ event, label, count }) => ({
                    name: w(`funnel_${event}${label ? `_${label}` : ""}`),
                    value: count,
                  }))}
                />
              </Panel>
              <Panel title={w("referrals")} note={w("h_referrals")}>
                <Facts
                  rows={[
                    {
                      name: w("referrals_invited"),
                      value: format.count(data.referrals.invited),
                    },
                    {
                      name: w("referrals_bought"),
                      value: format.count(data.referrals.bought),
                    },
                  ]}
                />
              </Panel>
            </div>
          </>
        )}
      </Loaded>
    </>
  );
}
