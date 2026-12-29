"use client";
import { useId, useState } from "react";
import {
  useFormat,
  useWords,
  type Compared,
  type Totals,
  type Unit,
} from "@/features/admin";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import styles from "./portal.module.css";

const METRICS = {
  dau: ["count", 1],
  wau: ["count", 1],
  mau: ["count", 1],
  stickiness: ["share", 1],
  newUsers: ["count", 1],
  activation: ["share", 1],
  referred: ["count", 1],
  messages: ["count", 1],
  chats: ["count", 1],
  revenue: ["money", 1],
  refunds: ["money", -1],
  net: ["money", 1],
  orders: ["count", 1],
  payingUsers: ["count", 1],
  conversion: ["share", 1],
  averageOrder: ["money", 1],
  arpu: ["money", 1],
  arppu: ["money", 1],
  repeatOrders: ["count", 1],
  repeatShare: ["share", 1],
  aiCost: ["money", 0],
  margin: ["share", 1],
  creditsSold: ["count", 1],
  creditsSpent: ["count", 0],
  creditsGiven: ["count", 0],
  creditsLeft: ["count", 0],
  openTickets: ["count", 0],
  errorShare: ["share", -1],
  firstTokenMs: ["ms", -1],
  answerCost: ["money", -1],
} as const satisfies Record<string, readonly [Unit, -1 | 0 | 1]>;

export type MetricName = keyof typeof METRICS;

export function Help({ text }: { text: string }) {
  const w = useWords();
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span
      className={styles.help}
      onPointerEnter={(event) =>
        event.pointerType === "mouse" && setOpen(true)
      }
      onPointerLeave={(event) =>
        event.pointerType === "mouse" && setOpen(false)
      }
    >
      <button
        type="button"
        aria-label={w("what_is_this")}
        aria-describedby={open ? id : undefined}
        onFocus={(event) =>
          event.target.matches(":focus-visible") && setOpen(true)
        }
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}
        onKeyDown={(event) => event.key === "Escape" && setOpen(false)}
      >
        <WorkspaceIcon name="info" size={14} />
      </button>
      {open && (
        <span role="tooltip" id={id}>
          {text}
        </span>
      )}
    </span>
  );
}

function Change({ metric, item }: { metric: MetricName; item: Compared }) {
  const w = useWords();
  const format = useFormat();
  const [unit, good] = METRICS[metric];
  const { value, previous } = item;
  if (value === null || previous === null) return null;
  if (unit !== "share" && previous === 0) return null;
  const change = unit === "share" ? value - previous : value / previous - 1;
  const flat = Math.abs(change) < 0.0005;
  const size =
    unit === "share"
      ? w("points", { value: format.count(Math.abs(change) * 100) })
      : format.share(Math.abs(change));
  const tone = flat || !good ? "calm" : change * good > 0 ? "good" : "bad";
  return (
    <span
      className={styles.change}
      data-tone={tone}
      title={w("before", { value: format.unit(previous, unit) })}
    >
      {!flat && (
        <span aria-hidden="true" data-down={change < 0 || undefined}>
          <WorkspaceIcon name="arrow-up" size={12} />
        </span>
      )}
      <span className={styles.hidden}>
        {flat ? "" : w(change > 0 ? "up" : "down")}
      </span>
      {flat ? w("no_change") : size}
    </span>
  );
}

export function Metrics({
  totals,
  names,
  lead = false,
}: {
  totals: Totals;
  names: readonly MetricName[];
  lead?: boolean;
}) {
  const w = useWords();
  const format = useFormat();
  return (
    <dl className={styles.metrics} data-lead={lead || undefined}>
      {names.map((name) => {
        const item = totals[name] ?? { value: null, previous: null };
        return (
          <div key={name}>
            <dt>
              {w(`m_${name}`)}
              <Help text={w(`h_${name}`)} />
            </dt>
            <dd>
              <strong
                title={
                  item.value === null
                    ? w("no_data")
                    : format.unit(item.value, METRICS[name][0])
                }
              >
                {format.unit(item.value, METRICS[name][0], true)}
              </strong>
              <Change metric={name} item={item} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
