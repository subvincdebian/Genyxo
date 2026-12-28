"use client";
import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import {
  Button,
  Modal,
  staffApi,
  staffDownload,
  useFilters,
  useFormat,
  useStaff,
  useStaffAction,
  useStaffQuery,
  useWords,
  withQuery,
  type InvoiceCheck,
  type PageOf,
  type PaymentEvent,
  type PaymentRow,
} from "@/features/admin";
import {
  Badge,
  DataTable,
  DateField,
  Empty,
  Facts,
  Loaded,
  PageHead,
  Pager,
  Panel,
  portalStyles as styles,
  RowButton,
  SearchField,
} from "@/widgets/admin";
import { Select } from "@/shared/ui/Select";
import { PAYMENT_STATUSES, PaymentStatus } from "./labels";

const KEYS = ["q", "status", "kind", "from", "to", "sort"] as const;
const KINDS = ["gift", "spend", "refund"] as const;

function Order({ row, onClose }: { row: PaymentRow; onClose: () => void }) {
  const w = useWords();
  const format = useFormat();
  const { can, href } = useStaff();
  const { act, busy } = useStaffAction();
  const [asking, setAsking] = useState<"approve" | "decline" | null>(null);
  const once = useRef(crypto.randomUUID());
  const events = useStaffQuery<PaymentEvent[]>(
    `transactions/${row.id}/payment-events`,
  );
  const undecided = !["APPROVED", "DECLINED"].includes(row.status);
  const isOrder = row.type === "PURCHASE" && row.provider !== "ADMIN_MANUAL";
  return (
    <Modal wide title={w("order", { id: row.id })} onClose={onClose}>
      <Facts
        rows={[
          { name: w("amount"), value: format.money(Number(row.amount)) },
          {
            name: w("credits"),
            value: format.count(Number(row.creditsAmount)),
          },
          {
            name: w("status"),
            value: <PaymentStatus status={row.status} />,
          },
          { name: w("provider"), value: row.provider },
          { name: w("date"), value: format.moment(row.createdAt) },
          {
            name: w("person"),
            value: can("users.read") ? (
              <Link href={href(`/users/${row.userId}`)} prefetch={false}>
                {row.user?.email ?? `#${row.userId}`}
              </Link>
            ) : (
              (row.user?.email ?? `#${row.userId}`)
            ),
          },
          ...(row.description
            ? [{ name: w("description"), value: row.description }]
            : []),
        ]}
      />
      {isOrder && (
        <>
          <h3 className={styles.label}>{w("order_events")}</h3>
          <Loaded query={events} rows={2}>
            {(list) =>
              list.length ? (
                <ul className={styles.lines}>
                  {list.map((event) => (
                    <li key={event.id}>
                      <span>
                        {event.source} · {event.outcome}
                        {event.paymentStatus ? ` · ${event.paymentStatus}` : ""}
                        {event.note && <small> {event.note}</small>}
                      </span>
                      <small>{format.moment(event.createdAt)}</small>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>{w("nothing_yet")}</Empty>
              )
            }
          </Loaded>
        </>
      )}
      {asking ? (
        <>
          <p>{w(`${asking}_text`)}</p>
          <div className={styles.actions}>
            <Button
              tone={asking === "approve" ? "main" : "danger"}
              busy={busy === asking}
              onClick={() =>
                void act(
                  asking,
                  () =>
                    staffApi(`${asking}-transaction`, {
                      method: "POST",
                      body: { txId: row.id },
                      once: `${asking}:${once.current}`,
                    }),
                  w(`${asking}_done`),
                ).then((done) => done !== null && onClose())
              }
            >
              {w(asking)}
            </Button>
            <Button onClick={() => setAsking(null)}>{w("cancel")}</Button>
          </div>
        </>
      ) : (
        <div className={styles.actions}>
          {isOrder && row.status === "APPROVED" && (
            <Button
              busy={busy === "invoice"}
              onClick={() =>
                void act("invoice", async () => {
                  await staffDownload(
                    `transactions/${row.id}/invoice`,
                    `invoice-${row.id}.pdf`,
                  );
                  return true;
                })
              }
            >
              {w("invoice")}
            </Button>
          )}
          {isOrder && undecided && can("payments.decide") && (
            <>
              <Button onClick={() => setAsking("approve")}>
                {w("approve")}
              </Button>
              <Button tone="danger" onClick={() => setAsking("decline")}>
                {w("decline")}
              </Button>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

function Invoices() {
  const w = useWords();
  const [asked, setAsked] = useState(false);
  const check = useStaffQuery<InvoiceCheck>(asked ? "invoices/audit" : null);
  return (
    <Panel
      title={w("invoice_check")}
      note={w("invoice_check_text")}
      actions={
        !asked && (
          <Button onClick={() => setAsked(true)}>{w("check_now")}</Button>
        )
      }
    >
      {asked && (
        <Loaded query={check} rows={1}>
          {({ ok, series }) =>
            ok ? (
              <Badge tone="good">{w("invoice_ok")}</Badge>
            ) : (
              <ul className={styles.lines}>
                {series
                  .filter((item) => item.missing.length)
                  .map((item) => (
                    <li key={item.series}>
                      <Badge tone="bad">
                        {w("invoice_missing", {
                          series: item.series,
                          numbers: item.missing.join(", "),
                        })}
                      </Badge>
                    </li>
                  ))}
              </ul>
            )
          }
        </Loaded>
      )}
    </Panel>
  );
}

export function Payments() {
  const w = useWords();
  const format = useFormat();
  const { can } = useStaff();
  const { act, busy } = useStaffAction();
  const { values, page, change } = useFilters(KEYS);
  const search = useCallback((q: string) => change({ q }), [change]);
  const [opened, setOpened] = useState<PaymentRow | null>(null);
  const payments = useStaffQuery<PageOf<PaymentRow>>(
    withQuery("transactions", { ...values, page, limit: 25 }),
  );
  return (
    <>
      <PageHead title={w("nav_payments")}>
        {can("payments.export") && (
          <Button
            busy={busy === "file"}
            onClick={() =>
              void act("file", async () => {
                await staffDownload(
                  withQuery("transactions/export", values),
                  "payments.csv",
                );
                return true;
              })
            }
          >
            CSV
          </Button>
        )}
      </PageHead>
      <div className={styles.filters}>
        <SearchField
          value={values.q}
          label={w("search_payments")}
          onChange={search}
        />
        <Select
          aria-label={w("status")}
          value={values.status}
          onChange={(event) => change({ status: event.target.value })}
        >
          <option value="">{w("any_status")}</option>
          {PAYMENT_STATUSES.map((status) => (
            <option key={status} value={status}>
              {w(`pay_${status}`)}
            </option>
          ))}
        </Select>
        <Select
          aria-label={w("kind")}
          value={values.kind}
          onChange={(event) => change({ kind: event.target.value })}
        >
          <option value="">{w("payments_purchase")}</option>
          {KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {w(`payments_${kind}`)}
            </option>
          ))}
        </Select>
        <Select
          aria-label={w("filter_sort")}
          value={values.sort}
          onChange={(event) => change({ sort: event.target.value })}
        >
          <option value="">{w("sort_newest")}</option>
          <option value="oldest">{w("sort_oldest")}</option>
          <option value="amount">{w("sort_amount")}</option>
        </Select>
        <DateField
          label={w("from")}
          value={values.from}
          onChange={(from) => change({ from })}
        />
        <DateField
          label={w("to")}
          value={values.to}
          onChange={(to) => change({ to })}
        />
      </div>
      <Panel>
        <Loaded query={payments}>
          {({ data, meta }) => (
            <div>
              <DataTable
                label={w("nav_payments")}
                empty={w("nothing_found")}
                rows={data}
                id={(row) => row.id}
                open={setOpened}
                columns={[
                  {
                    name: w("order_short"),
                    cell: (row) => (
                      <RowButton onClick={() => setOpened(row)}>
                        #{row.id}
                      </RowButton>
                    ),
                  },
                  {
                    name: w("person"),
                    wide: true,
                    cell: (row) => row.user?.email ?? `#${row.userId}`,
                  },
                  {
                    name: w("amount"),
                    number: true,
                    cell: (row) => format.money(Number(row.amount)),
                  },
                  {
                    name: w("credits"),
                    number: true,
                    cell: (row) => format.count(Number(row.creditsAmount)),
                  },
                  {
                    name: w("status"),
                    cell: (row) => <PaymentStatus status={row.status} />,
                  },
                  { name: w("provider"), cell: (row) => row.provider },
                  {
                    name: w("date"),
                    number: true,
                    cell: (row) => format.moment(row.createdAt),
                  },
                ]}
              />
              <Pager
                page={meta.page}
                last={meta.lastPage}
                total={meta.total}
                go={(next) => change({ page: String(next) })}
              />
            </div>
          )}
        </Loaded>
      </Panel>
      <Invoices />
      {opened && <Order row={opened} onClose={() => setOpened(null)} />}
    </>
  );
}
