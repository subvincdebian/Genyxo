"use client";
import { useMemo } from "react";
import {
  useFormat,
  usePeriod,
  useStaffQuery,
  useWords,
  withQuery,
  type AiReport,
} from "@/features/admin";
import {
  DataTable,
  Empty,
  Loaded,
  Metrics,
  Panel,
  portalStyles as styles,
  Ranking,
  ReportHead,
  TrendChart,
} from "@/widgets/admin";

const SHOWN_MODELS = 8;

function Charts({ report }: { report: AiReport }) {
  const w = useWords();
  const { days, series } = report;
  const talk = useMemo(
    () => [
      { label: w("m_messages"), values: series.messages },
      { label: w("m_chats"), values: series.chats },
    ],
    [series, w],
  );
  const cost = useMemo(
    () => [{ label: w("m_aiCost"), values: series.aiCost }],
    [series, w],
  );
  return (
    <div className={styles.grid}>
      <TrendChart
        title={w("messages_and_chats")}
        help={w("h_messages")}
        days={days}
        series={talk}
      />
      <TrendChart
        title={w("m_aiCost")}
        help={w("h_aiCost")}
        days={days}
        series={cost}
        unit="money"
        kind="bar"
      />
    </div>
  );
}

export function AiUsage() {
  const w = useWords();
  const format = useFormat();
  const period = usePeriod();
  const report = useStaffQuery<AiReport>(withQuery("metrics/ai", period.query));
  const share = (rows: AiReport["share"]) => {
    const all = rows.reduce((sum, { value }) => sum + value, 0);
    const rest = rows
      .slice(SHOWN_MODELS)
      .reduce((sum, { value }) => sum + value, 0);
    return [
      ...rows.slice(0, SHOWN_MODELS),
      ...(rest ? [{ name: w("other"), value: rest }] : []),
    ].map((row) => ({ ...row, note: format.share(row.value / all) }));
  };
  return (
    <>
      <ReportHead
        title={w("nav_ai")}
        report={report.data}
        file="ai"
        needs="metrics.export"
      />
      <Loaded query={report}>
        {(data) => (
          <>
            <Metrics
              totals={data.totals}
              names={[
                "messages",
                "chats",
                "errorShare",
                "firstTokenMs",
                "aiCost",
                "answerCost",
              ]}
            />
            <Charts report={data} />
            <div className={styles.grid}>
              <Panel title={w("model_share")} note={w("h_model_share")}>
                <Ranking rows={share(data.share)} />
              </Panel>
              <Panel title={w("media")}>
                {data.media.length ? (
                  <ul className={styles.lines}>
                    {data.media.map(({ kind, total, failed }) => (
                      <li key={kind}>
                        <span>{w(`kind_${kind}`)}</span>
                        <span>
                          {format.count(total)}
                          {failed > 0 && (
                            <small>
                              {" "}
                              {w("failed_count", { count: failed })}
                            </small>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty>{w("no_data_period")}</Empty>
                )}
              </Panel>
            </div>
            <Panel title={w("cost_by_model")} note={w("h_aiCost")}>
              <DataTable
                label={w("cost_by_model")}
                empty={w("no_data_period")}
                rows={data.models}
                id={(row) => `${row.model}:${row.kind}`}
                columns={[
                  {
                    name: w("model"),
                    wide: true,
                    cell: (row) => (
                      <>
                        {row.model}
                        <small>{w(`kind_${row.kind}`)}</small>
                      </>
                    ),
                  },
                  {
                    name: w("answers"),
                    number: true,
                    cell: (row) => format.count(row.answers),
                  },
                  {
                    name: w("errors"),
                    number: true,
                    cell: (row) => format.count(row.errors),
                  },
                  {
                    name: w("tokens"),
                    number: true,
                    cell: (row) => (
                      <>
                        {`${format.count(row.inputTokens, true)} / ${format.count(row.outputTokens, true)}`}
                        {Boolean(row.cachedTokens && row.inputTokens) && (
                          <small>
                            {w("cached_share", {
                              share: format.share(
                                (row.cachedTokens ?? 0) / row.inputTokens,
                              ),
                            })}
                          </small>
                        )}
                      </>
                    ),
                  },
                  {
                    name: w("m_firstTokenMs"),
                    number: true,
                    cell: (row) => format.unit(row.firstTokenMs, "ms"),
                  },
                  {
                    name: w("m_aiCost"),
                    number: true,
                    cell: (row) => format.money(row.cost),
                  },
                ]}
              />
            </Panel>
            {data.failures && (
              <Panel title={w("model_failures")} note={w("h_model_failures")}>
                <DataTable
                  label={w("model_failures")}
                  empty={w("no_failures")}
                  rows={data.failures}
                  id={(row) => `${row.model}:${row.reason}`}
                  columns={[
                    { name: w("model"), wide: true, cell: (row) => row.model },
                    {
                      name: w("reason"),
                      cell: (row) => w(`refused_${row.reason}`),
                    },
                    {
                      name: w("errors"),
                      number: true,
                      cell: (row) => format.count(row.total),
                    },
                  ]}
                />
              </Panel>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}
