"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import {
  Button,
  Modal,
  staffApi,
  useFormat,
  useStaff,
  useStaffAction,
  useStaffQuery,
  useWords,
  type UserCard as Card,
} from "@/features/admin";
import {
  Badge,
  Empty,
  Facts,
  Loaded,
  PageHead,
  Panel,
  portalStyles as styles,
} from "@/widgets/admin";
import { PaymentStatus, TicketBadge } from "./labels";

export function Gift({
  user,
  onClose,
}: {
  user: Pick<Card, "id" | "email" | "name"> & Partial<Pick<Card, "giftLimit">>;
  onClose: () => void;
}) {
  const w = useWords();
  const format = useFormat();
  const { act, busy } = useStaffAction();
  const [amount, setAmount] = useState("");
  const once = useRef(crypto.randomUUID());
  const value = Number(amount);
  const most = user.giftLimit?.each ?? 1_000_000;
  const valid = Number.isInteger(value) && value >= 1 && value <= most;
  return (
    <Modal title={w("give_credits")} onClose={onClose}>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) return;
          void act(
            "gift",
            () =>
              staffApi("add-credits", {
                method: "POST",
                body: { userId: user.id, amount: value },
                once: once.current,
              }),
            w("gift_done", { count: format.count(value) }),
          ).then((done) => done !== null && onClose());
        }}
      >
        <p>{w("gift_text", { name: user.name || user.email })}</p>
        <label>
          {w("credits")}
          <input
            className={styles.input}
            autoFocus
            inputMode="numeric"
            value={amount}
            onChange={(event) =>
              setAmount(event.target.value.replace(/\D/g, "").slice(0, 7))
            }
          />
          {user.giftLimit && (
            <span className={styles.hint}>
              {w("gift_limit", {
                each: format.count(user.giftLimit.each),
                day: format.count(user.giftLimit.day),
              })}
            </span>
          )}
        </label>
        <div className={styles.actions}>
          <Button
            type="submit"
            tone="main"
            disabled={!valid}
            busy={busy === "gift"}
          >
            {w("give_credits")}
          </Button>
          <Button onClick={onClose}>{w("cancel")}</Button>
        </div>
      </form>
    </Modal>
  );
}

export function Confirm({
  title,
  text,
  action,
  busy,
  onClose,
  run,
}: {
  title: string;
  text: string;
  action: string;
  busy: boolean;
  onClose: () => void;
  run: () => void;
}) {
  const w = useWords();
  return (
    <Modal title={title} onClose={onClose}>
      <p>{text}</p>
      <div className={styles.actions}>
        <Button tone="danger" busy={busy} onClick={run}>
          {action}
        </Button>
        <Button onClick={onClose}>{w("cancel")}</Button>
      </div>
    </Modal>
  );
}

function Person({ user }: { user: Card }) {
  const w = useWords();
  const format = useFormat();
  const { can, href } = useStaff();
  const { act, busy } = useStaffAction();
  const [dialog, setDialog] = useState<"gift" | "block" | "sign-out" | null>(
    null,
  );
  const send = (name: "block" | "unblock" | "sign-out") =>
    act(
      name,
      () =>
        staffApi(`users/${user.id}/${name}`, { method: "POST", body: {} }),
      w(`${name.replace("-", "_")}_done`),
    ).then((done) => done !== null && setDialog(null));
  return (
    <>
      <PageHead title={user.name || user.email} note={user.email}>
        {can("credits.give") && (
          <Button tone="main" onClick={() => setDialog("gift")}>
            {w("give_credits")}
          </Button>
        )}
        {can("users.manage") && (
          <>
            <Button onClick={() => setDialog("sign-out")}>
              {w("sign_out_everywhere")}
            </Button>
            {user.blockedAt ? (
              <Button
                busy={busy === "unblock"}
                onClick={() => void send("unblock")}
              >
                {w("unblock")}
              </Button>
            ) : (
              !user.staff && (
                <Button tone="danger" onClick={() => setDialog("block")}>
                  {w("block")}
                </Button>
              )
            )}
          </>
        )}
      </PageHead>
      <Panel>
        <Facts
          rows={[
            { name: "ID", value: user.id },
            { name: w("balance"), value: format.count(user.credits) },
            {
              name: w("status"),
              value: (
                <Badge
                  tone={
                    user.blockedAt ? "bad" : user.verified ? "good" : "calm"
                  }
                >
                  {w(
                    user.blockedAt
                      ? "blocked"
                      : user.verified
                        ? "verified"
                        : "not_verified",
                  )}
                </Badge>
              ),
            },
            {
              name: w("joined"),
              value: user.createdAt
                ? format.longDay(user.createdAt)
                : w("before_tracking"),
            },
            {
              name: w("last_active"),
              value: user.lastActiveDay
                ? format.longDay(user.lastActiveDay)
                : "–",
            },
            { name: w("sessions"), value: format.count(user.sessions) },
            { name: w("m_chats"), value: format.count(user.chats) },
            {
              name: w("nav_team"),
              value: w(user.staff ? "yes" : "no"),
            },
          ]}
        />
      </Panel>
      <div className={styles.grid}>
        {user.payments && (
          <Panel
            title={w("nav_payments")}
            note={w("bought", {
              count: user.payments.orders,
              amount: format.money(user.payments.amount),
            })}
          >
            {user.payments.recent.length ? (
              <ul className={styles.lines}>
                {user.payments.recent.map((row) => (
                  <li key={row.id}>
                    <Link href={href(`/payments?q=${row.id}`)} prefetch={false}>
                      #{row.id} · {format.money(Number(row.amount))}
                    </Link>
                    <PaymentStatus status={row.status} />
                    <small>{format.moment(row.createdAt)}</small>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>{w("nothing_yet")}</Empty>
            )}
          </Panel>
        )}
        <Panel title={w("nav_support")}>
          {user.tickets.length ? (
            <ul className={styles.lines}>
              {user.tickets.map((row) => (
                <li key={row.id}>
                  {can("tickets.read") ? (
                    <Link
                      href={href(`/support?ticket=${row.id}`)}
                      prefetch={false}
                    >
                      {row.subject}
                    </Link>
                  ) : (
                    <span>{row.subject}</span>
                  )}
                  <TicketBadge status={row.status} />
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{w("nothing_yet")}</Empty>
          )}
        </Panel>
        <Panel title={w("gifts")}>
          {user.gifts.length ? (
            <ul className={styles.lines}>
              {user.gifts.map((row) => (
                <li key={row.id}>
                  <span>
                    {w("credits_count", {
                      count: format.count(row.creditsAmount),
                    })}
                  </span>
                  <small>{format.moment(row.createdAt)}</small>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{w("nothing_yet")}</Empty>
          )}
        </Panel>
      </div>
      {dialog === "gift" && (
        <Gift user={user} onClose={() => setDialog(null)} />
      )}
      {(dialog === "block" || dialog === "sign-out") && (
        <Confirm
          title={w(dialog === "block" ? "block" : "sign_out_everywhere")}
          text={w(dialog === "block" ? "block_text" : "sign_out_text")}
          action={w(dialog === "block" ? "block" : "sign_out")}
          busy={busy === dialog}
          onClose={() => setDialog(null)}
          run={() => void send(dialog)}
        />
      )}
    </>
  );
}

export function UserCard({ id }: { id: number }) {
  const w = useWords();
  const { href } = useStaff();
  const user = useStaffQuery<Card>(`users/${id}`);
  return (
    <>
      <p className={styles.since}>
        <Link href={href("/users")} prefetch={false}>
          {w("back_to_users")}
        </Link>
      </p>
      <Loaded query={user}>{(data) => <Person user={data} />}</Loaded>
    </>
  );
}
