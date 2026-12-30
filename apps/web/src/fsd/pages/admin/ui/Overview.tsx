"use client";
import { useMemo } from "react";
import Link from "next/link";
import {
  useFormat,
  usePeriod,
  useStaff,
  useStaffQuery,
  useWords,
  withQuery,
  type Attention,
  type OverviewReport,
} from "@/features/admin";
import {
  Badge,
  Loaded,
  Metrics,
  Panel,
  portalStyles as styles,
  ReportHead,
  TrendChart,
} from "@/widgets/admin";

function NeedsAttention({ data }: { data: Attention }) {
  const w = useWords();
  const format = useFormat();
  const { href, can } = useStaff();
  const rows = [
    {
      key: "stuckPayments",
      count: data.stuckPayments,
      to: "/payments?status=CONFIRMING",
      needs: "payments.read",
    },
    {
      key: "oldTickets",
      count: data.oldTickets,
      to: "/support?status=OPEN&sort=oldest",
      needs: "tickets.read",
    },
    {
      key: "failedJobs",
      count: data.failedJobs,
      to: "/system",
      needs: "system.read",
    },
    {
      key: "failedSteps",
      count: data.failedSteps,
      to: "/system",
      needs: "system.read",
    },
    {
      key: "priceChanges",
      count: data.priceChanges ?? 0,
      to: "/prices",
      needs: "prices.read",
    },
  ].filter(({ count }) => count > 0);
  const spend = data.spendShare ?? 0;
  if (!rows.length && spend < 0.8)
    return <Badge tone="good">{w("all_calm")}</Badge>;
  return (
    <ul className={styles.lines}>
      {spend >= 0.8 && (
        <li>
          <Badge tone={spend >= 1 ? "bad" : "warn"}>
            {w("attention_spend", { share: format.share(spend) })}
          </Badge>
          {can("system.read") && (
            <Link href={href("/system")} prefetch={false}>
              {w("open")}
            </Link>
          )}
        </li>
      )}
      {rows.map(({ key, count, to, needs }) => (
        <li key={key}>
          <Badge tone="warn">{w(`attention_${key}`, { count })}</Badge>
          {can(needs) && (
            <Link href={href(to)} prefetch={false}>
              {w("open")}
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}

function Charts({ report }: { report: OverviewReport }) {
  const w = useWords();
  const { days, series } = report;
  const active = useMemo(
    () => [
      { label: w("m_mau"), values: series.mau },
      { label: w("m_wau"), values: series.wau },
      { label: w("m_dau"), values: series.dau },
    ],
    [series, w],
  );
  const added = useMemo(
    () => [{ label: w("m_newUsers"), values: series.newUsers }],
    [series, w],
  );
  const money = useMemo(
    () => [
      { label: w("m_net"), values: series.net },
      { label: w("m_aiCost"), values: series.aiCost },
    ],
    [series, w],
  );
  return (
    <>
      <TrendChart
        title={w("active_people")}
        help={w("h_active")}
        days={days}
        series={active}
      />
      <div className={styles.grid}>
        <TrendChart
          title={w("m_newUsers")}
          help={w("h_newUsers")}
          days={days}
          series={added}
          kind="bar"
        />
        <TrendChart
          title={w("net_and_cost")}
          help={w("h_margin")}
          days={days}
          series={money}
          unit="money"
        />
      </div>
    </>
  );
}

export function Overview() {
  const w = useWords();
  const period = usePeriod();
  const report = useStaffQuery<OverviewReport>(
    withQuery("metrics/overview", period.query),
  );
  const attention = useStaffQuery<Attention>("attention");
  return (
    <>
      <ReportHead
        title={w("nav_overview")}
        report={report.data}
        file="overview"
        needs="metrics.export"
      />
      <Loaded query={report}>
        {(data) => (
          <>
            <Metrics
              lead
              totals={data.totals}
              names={["mau", "newUsers", "net", "margin"]}
            />
            <Panel title={w("needs_attention")}>
              <Loaded query={attention} rows={1}>
                {(items) => <NeedsAttention data={items} />}
              </Loaded>
            </Panel>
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
                "refunds",
                "aiCost",
                "creditsLeft",
                "openTickets",
                "messages",
              ]}
            />
          </>
        )}
      </Loaded>
    </>
  );
}
