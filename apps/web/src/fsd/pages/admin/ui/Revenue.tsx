"use client";
import { useMemo } from "react";
import {
  usePeriod,
  useStaffQuery,
  useWords,
  withQuery,
  type RevenueReport,
} from "@/features/admin";
import {
  Loaded,
  Metrics,
  Panel,
  portalStyles as styles,
  Ranking,
  ReportHead,
  TrendChart,
} from "@/widgets/admin";

function Charts({ report }: { report: RevenueReport }) {
  const w = useWords();
  const { days, series } = report;
  const money = useMemo(
    () => [
      { label: w("m_revenue"), values: series.revenue },
      { label: w("m_refunds"), values: series.refunds },
    ],
    [series, w],
  );
  const orders = useMemo(
    () => [{ label: w("m_orders"), values: series.orders }],
    [series, w],
  );
  const credits = useMemo(
    () => [
      { label: w("m_creditsSold"), values: series.creditsSold },
      { label: w("m_creditsSpent"), values: series.creditsSpent },
      { label: w("m_creditsGiven"), values: series.creditsGiven },
    ],
    [series, w],
  );
  return (
    <>
      <TrendChart
        title={w("revenue_by_day")}
        help={w("h_revenue")}
        days={days}
        series={money}
        unit="money"
        kind="bar"
      />
      <div className={styles.grid}>
        <TrendChart
          title={w("m_orders")}
          help={w("h_orders")}
          days={days}
          series={orders}
          kind="bar"
        />
        <TrendChart
          title={w("credits")}
          help={w("h_credits")}
          days={days}
          series={credits}
        />
      </div>
    </>
  );
}

export function Revenue() {
  const w = useWords();
  const period = usePeriod();
  const report = useStaffQuery<RevenueReport>(
    withQuery("metrics/revenue", period.query),
  );
  return (
    <>
      <ReportHead
        title={w("nav_revenue")}
        report={report.data}
        file="revenue"
        needs="revenue.read"
      />
      <Loaded query={report}>
        {(data) => (
          <>
            <Metrics
              lead
              totals={data.totals}
              names={["net", "orders", "payingUsers", "margin"]}
            />
            <Charts report={data} />
            <Metrics
              totals={data.totals}
              names={[
                "revenue",
                "refunds",
                "averageOrder",
                "arpu",
                "arppu",
                "conversion",
                "repeatOrders",
                "repeatShare",
                "aiCost",
                "creditsSold",
                "creditsSpent",
                "creditsGiven",
                "creditsLeft",
              ]}
            />
            <div className={styles.grid}>
              <Panel title={w("by_pack")}>
                <Ranking
                  unit="money"
                  rows={data.packs.map(({ name, revenue, orders }) => ({
                    name: name === "Other" ? w("other") : name,
                    value: revenue,
                    note: w("orders_count", { count: orders }),
                  }))}
                />
              </Panel>
              <Panel title={w("by_provider")}>
                <Ranking
                  unit="money"
                  rows={data.providers.map(({ name, revenue }) => ({
                    name,
                    value: revenue,
                  }))}
                />
              </Panel>
            </div>
          </>
        )}
      </Loaded>
    </>
  );
}
