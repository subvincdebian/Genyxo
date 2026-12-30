"use client";
import {
  Button,
  staffApi,
  useFormat,
  usePeriod,
  useStaffAction,
  useStaffQuery,
  useWords,
  withQuery,
  type PriceFinding,
  type PricesReport,
  type PriceWatch,
} from "@/features/admin";
import {
  Badge,
  DataTable,
  Loaded,
  Panel,
  ReportHead,
} from "@/widgets/admin";

const TONES: Readonly<
  Record<PriceFinding["kind"], "bad" | "warn" | "good" | "calm">
> = {
  gone: "bad",
  dearer: "bad",
  leaving: "warn",
  newer: "calm",
  cheaper: "good",
  fresh: "calm",
};

const priceOf = (price: PriceFinding["now"]) =>
  price
    ? `$${Number(price.input.toFixed(3))} / $${Number(price.output.toFixed(3))}`
    : "—";

function creditsOf({ credits, advised }: PriceFinding) {
  if (credits === undefined || advised === undefined)
    return String(credits ?? advised ?? "—");
  return credits === advised ? String(credits) : `${credits} → ${advised}`;
}

function Changes() {
  const w = useWords();
  const format = useFormat();
  const { act, busy } = useStaffAction();
  const watch = useStaffQuery<PriceWatch>("metrics/prices/watch");
  const report = watch.data?.report;
  const about = ({ replaces, until, score }: PriceFinding) =>
    [
      replaces && w("watch_instead", { model: replaces }),
      until && w("watch_until", { date: format.longDay(until) }),
      score && w("watch_score", { score }),
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <Panel
      title={w("watch_title")}
      note={
        watch.data &&
        (report
          ? w("watch_note", {
              date: format.moment(report.at),
              count: report.checked,
            })
          : w("watch_never"))
      }
      actions={
        <Button
          busy={busy === "watch"}
          onClick={() =>
            void act(
              "watch",
              () => staffApi("metrics/prices/watch", { method: "POST" }),
              w("watch_done"),
            )
          }
        >
          {w("watch_check")}
        </Button>
      }
    >
      <Loaded query={watch} rows={1}>
        {() =>
          report && !report.findings.length ? (
            <Badge tone="good">{w("watch_calm")}</Badge>
          ) : report ? (
            <DataTable
              label={w("watch_title")}
              empty={w("watch_calm")}
              rows={report.findings}
              id={(row) => `${row.kind} ${row.model}`}
              columns={[
                {
                  name: w("model"),
                  wide: true,
                  cell: (row) => (
                    <>
                      {row.model}
                      {about(row) && <small>{about(row)}</small>}
                    </>
                  ),
                },
                {
                  name: w("watch_what"),
                  cell: (row) => (
                    <Badge tone={TONES[row.kind]}>
                      {w(`watch_${row.kind}`)}
                    </Badge>
                  ),
                },
                {
                  name: w("watch_ours"),
                  number: true,
                  cell: (row) => priceOf(row.ours),
                },
                {
                  name: w("watch_now"),
                  number: true,
                  cell: (row) => priceOf(row.now),
                },
                {
                  name: w("watch_credits"),
                  number: true,
                  cell: creditsOf,
                },
              ]}
            />
          ) : null
        }
      </Loaded>
    </Panel>
  );
}

export function Prices() {
  const w = useWords();
  const format = useFormat();
  const period = usePeriod();
  const report = useStaffQuery<PricesReport>(
    withQuery("metrics/prices", period.query),
  );
  return (
    <>
      <ReportHead
        title={w("nav_prices")}
        report={report.data}
        file="prices"
        needs="never"
      />
      <Changes />
      <Loaded query={report}>
        {(data) => (
          <>
            <Panel title={w("packs")} note={w("prices_note")}>
              <DataTable
                label={w("packs")}
                empty={w("nothing_found")}
                rows={data.packs}
                id={(row) => row.id}
                columns={[
                  { name: w("name"), wide: true, cell: (row) => row.name },
                  {
                    name: w("price"),
                    number: true,
                    cell: (row) => format.money(row.price),
                  },
                  {
                    name: w("credits"),
                    number: true,
                    cell: (row) => format.count(row.credits),
                  },
                  {
                    name: w("credit_price"),
                    number: true,
                    cell: (row) => format.money(row.creditPrice),
                  },
                  {
                    name: w("m_orders"),
                    number: true,
                    cell: (row) => format.count(row.orders),
                  },
                  {
                    name: w("m_revenue"),
                    number: true,
                    cell: (row) => format.money(row.revenue),
                  },
                ]}
              />
            </Panel>
            <Panel
              title={w("models")}
              note={w("models_note", { price: format.money(data.creditPrice) })}
            >
              <DataTable
                label={w("models")}
                empty={w("nothing_found")}
                rows={data.models}
                id={(row) => row.id}
                columns={[
                  {
                    name: w("model"),
                    wide: true,
                    cell: (row) => (
                      <>
                        {row.id}
                        <small>{w(`kind_${row.type}`)}</small>
                      </>
                    ),
                  },
                  {
                    name: w("price_credits"),
                    number: true,
                    cell: (row) =>
                      row.credits ? format.count(row.credits) : w("free"),
                  },
                  {
                    name: w("answers"),
                    number: true,
                    cell: (row) => format.count(row.answers),
                  },
                  {
                    name: w("cost_each"),
                    number: true,
                    cell: (row) => format.unit(row.cost, "money"),
                  },
                  {
                    name: w("m_margin"),
                    number: true,
                    cell: (row) => format.unit(row.margin, "share"),
                  },
                ]}
              />
            </Panel>
          </>
        )}
      </Loaded>
    </>
  );
}
