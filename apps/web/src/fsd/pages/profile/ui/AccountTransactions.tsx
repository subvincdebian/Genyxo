"use client";
import { useMemo } from "react";
import { ModelLogo } from "@/shared/ui/ModelLogo";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { accountRequest, type Ledger } from "../model/account";
import { useFeed } from "../model/use-feed";
import { Action, Section, State, useAccountText } from "./account-ui";
import { useAgeFilter, useMoments } from "./list-parts";
import { RecordList } from "./RecordList";
import styles from "./RecordList.module.css";

type Item = Ledger["items"][number];
const SIZE = 100;
const load = async (cursor: string) => {
  const page = Number(cursor || 1);
  const data = await accountRequest<Ledger>(
    `profile/transactions?page=${page}&limit=${SIZE}`,
  );
  return {
    items: data.items,
    next: page < data.meta.totalPages ? String(page + 1) : null,
  };
};

export function AccountTransactions() {
  const { text, lang } = useAccountText();
  const { moment } = useMoments();
  const feed = useFeed<Item>(load);
  const age = useAgeFilter<Item>((item) => item.createdAt);
  const number = useMemo(
    () => new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }),
    [lang],
  );
  const money = useMemo(
    () => new Intl.NumberFormat(lang, { style: "currency", currency: "USD" }),
    [lang],
  );
  const kinds = {
    PURCHASE: text("purchases", "Purchases"),
    SPEND: text("usage", "Usage"),
    REFUND: text("refunds", "Refunds"),
  } as const;
  const nameOf = (item: Item) =>
    item.description ||
    text(
      item.type.toLowerCase(),
      item.type === "PURCHASE"
        ? "Credit purchase"
        : item.type === "SPEND"
          ? "AI usage"
          : "Refund",
    );
  const states = {
    done: text("status_approved", "approved"),
    waiting: text("status_waiting", "Awaiting payment"),
    unpaid: text("status_unpaid", "Not paid"),
  } as const;
  const stateOf = (item: Item): keyof typeof states =>
    item.status === "APPROVED"
      ? "done"
      : item.status === "PENDING"
        ? "waiting"
        : "unpaid";
  const signed = (item: Item) =>
    (item.type === "SPEND" ? -1 : 1) * Math.abs(item.creditsAmount);
  const title = text("transaction_history", "Transaction history");
  return (
    <Section
      title={title}
      description={text(
        "history_help",
        "Your credit purchases, AI usage and refunds.",
      )}
    >
      <State
        loading={feed.loading && !feed.items.length}
        error={feed.items.length ? null : feed.error}
        retry={feed.refresh}
      >
        <RecordList
          id="transactions"
          label={title}
          items={feed.items}
          keyOf={(item) => String(item.id)}
          nameOf={nameOf}
          textOf={(item) => `${nameOf(item)} ${item.id}`}
          columns={[
            {
              id: "name",
              label: text("activity", "Activity"),
              value: nameOf,
              show: (item) => (
                <span className={styles.cell}>
                  {item.type === "SPEND" ? (
                    <ModelLogo model={item.description || "AI"} />
                  ) : (
                    <WorkspaceIcon
                      name={item.type === "PURCHASE" ? "wallet" : "arrow-left"}
                      size={17}
                    />
                  )}
                  <span>{nameOf(item)}</span>
                </span>
              ),
              fixed: true,
            },
            {
              id: "credits",
              label: text("credits", "Credits"),
              value: signed,
              show: (item) =>
                `${item.type === "SPEND" ? "−" : "+"}${number.format(Math.abs(item.creditsAmount))}`,
              end: true,
            },
            {
              id: "amount",
              label: text("amount", "Amount"),
              value: (item) => Number(item.amount) || 0,
              show: (item) =>
                Number(item.amount) > 0
                  ? money.format(Number(item.amount))
                  : "—",
              end: true,
            },
            {
              id: "status",
              label: text("status", "Status"),
              value: (item) => states[stateOf(item)],
            },
            {
              id: "date",
              label: text("date", "Date"),
              value: (item) => item.createdAt,
              show: (item) => moment(item.createdAt),
            },
          ]}
          filters={[
            {
              id: "type",
              label: text("list_type", "Type"),
              options: (["PURCHASE", "SPEND", "REFUND"] as const).map(
                (type) => ({
                  id: type,
                  label: kinds[type],
                  match: (item: Item) => item.type === type,
                }),
              ),
            },
            {
              id: "status",
              label: text("status", "Status"),
              options: (["done", "waiting", "unpaid"] as const).map((id) => ({
                id,
                label: states[id],
                match: (item: Item) => stateOf(item) === id,
              })),
            },
            age,
          ]}
          initial={{ sort: "date", down: true, hidden: ["amount"] }}
          exportName="genyxo-transactions"
          empty={
            <p>
              {text(
                "no_transactions",
                "No transactions here yet. Your activity will appear here as you use Genyxo.",
              )}
            </p>
          }
          more={
            feed.next && (
              <Action busy={feed.loading} onClick={feed.more}>
                {feed.error
                  ? text("try_again", "Try again")
                  : text("load_older", "Load older")}
              </Action>
            )
          }
        />
      </State>
    </Section>
  );
}
