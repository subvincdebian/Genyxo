"use client";
import {
  useFormat,
  usePeriod,
  useStaffQuery,
  useWords,
  withQuery,
  type PricesReport,
} from "@/features/admin";
import {
  DataTable,
  Loaded,
  Panel,
  ReportHead,
} from "@/widgets/admin";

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
