import { useMemo, useRef, useState } from "react";
import { api } from "../api";
import { useWorkspace } from "../app-context";
import { openExternal } from "../Markdown";
import { changeOwn, lowMarks, useOwn } from "../own-settings";
import { usePreferences } from "../preferences-context";
import { saveFile } from "../save-file";
import { Button, CopyButton, useFeedback } from "../ui";
import { useRemote } from "../use-remote";
import { Loaded, Section, Select, Setting, useDates } from "./parts";
import { Records, type Column, type Filter } from "./Records";

const shop = "https://genyxo.com/profile#billing";

type Row = Awaited<ReturnType<typeof api.transactions>>["items"][number];
type Purchase = Awaited<ReturnType<typeof api.purchases>>["items"][number];
const rowKey = (item: Readonly<{ id: number }>) => String(item.id);

function Transactions() {
  const { t, locale } = usePreferences();
  const { moment } = useDates();
  const { report } = useFeedback();
  const list = useRemote(firstPage);
  const page = useRef(1);
  const [busy, setBusy] = useState(false);
  const label = t("Transactions", "Операции");
  const kinds = useMemo<Readonly<Record<string, string>>>(
    () => ({
      PURCHASE: t("Top-up", "Пополнение"),
      SPEND: t("Request", "Запрос"),
      REFUND: t("Refund", "Возврат"),
    }),
    [t],
  );
  const signed = (item: Row) =>
    item.type === "SPEND" ? -Math.abs(item.credits) : Math.abs(item.credits);
  const columns = useMemo<readonly Column<Row>[]>(
    () => [
      {
        id: "type",
        label: t("Type", "Тип"),
        value: (item) => kinds[item.type] ?? item.type,
        fixed: true,
        width: "minmax(6rem, 0.5fr)",
      },
      {
        id: "about",
        label: t("Description", "Описание"),
        value: (item) => item.description,
        show: (item) => (
          <span title={item.description}>{item.description}</span>
        ),
        width: "minmax(6rem, 1fr)",
      },
      {
        id: "date",
        label: t("Date", "Дата"),
        value: (item) => item.createdAt,
        show: (item) => moment(item.createdAt),
      },
      {
        id: "credits",
        label: t("Credits", "Кредиты"),
        value: signed,
        show: (item) => (
          <b data-up={item.type !== "SPEND" || undefined}>
            {signed(item).toLocaleString(locale, {
              maximumFractionDigits: 2,
              signDisplay: "exceptZero",
            })}
          </b>
        ),
        end: true,
      },
    ],
    [kinds, locale, moment, t],
  );
  const filters = useMemo<readonly Filter<Row>[]>(
    () => [
      {
        id: "type",
        label: t("Type", "Тип"),
        options: Object.entries(kinds).map(([id, name]) => ({
          id,
          label: name,
          match: (item) => item.type === id,
        })),
      },
    ],
    [kinds, t],
  );
  async function more() {
    setBusy(true);
    try {
      const next = await api.transactions(page.current + 1);
      page.current += 1;
      list.change((data) => {
        const known = new Set(data.items.map(({ id }) => id));
        return {
          items: [
            ...data.items,
            ...next.items.filter(({ id }) => !known.has(id)),
          ],
          hasMore: next.hasMore,
        };
      });
    } catch (error) {
      report(error, () => void more());
    } finally {
      setBusy(false);
    }
  }
  return (
    <Section title={label}>
      <div data-setting="transactions">
        <Loaded source={list} rows={6}>
          {({ items, hasMore }) => (
            <Records
              id="transactions"
              label={label}
              items={items}
              keyOf={rowKey}
              nameOf={(item) => item.description || item.type}
              columns={columns}
              filters={filters}
              initial={{ sort: "date", down: true }}
              exportName="genyxo-transactions"
              more={
                hasMore && (
                  <Button tone="plain" busy={busy} onClick={() => void more()}>
                    {t("Load older", "Загрузить более старые")}
                  </Button>
                )
              }
              empty={t("No transactions yet", "Операций пока нет")}
            />
          )}
        </Loaded>
      </div>
    </Section>
  );
}
const firstPage = () => api.transactions(1);

function Purchases() {
  const { t, locale } = usePreferences();
  const { report } = useFeedback();
  const { moment } = useDates();
  const list = useRemote(api.purchases);
  const states = useMemo<Readonly<Record<string, string>>>(
    () => ({
      paid: t("Paid", "Оплачено"),
      failed: t("Not paid", "Не оплачено"),
      partial: t("Paid in part", "Оплачено частично"),
      pending: t("Waiting for payment", "Ждёт оплаты"),
    }),
    [t],
  );
  const columns = useMemo<readonly Column<Purchase>[]>(
    () => [
      {
        id: "pack",
        label: t("Purchase", "Покупка"),
        value: (item) => item.pack,
        fixed: true,
      },
      {
        id: "status",
        label: t("State", "Состояние"),
        value: (item) => states[item.status] ?? item.status,
      },
      {
        id: "date",
        label: t("Date", "Дата"),
        value: (item) => item.createdAt,
        show: (item) => moment(item.createdAt),
      },
      {
        id: "sum",
        label: t("Amount", "Сумма"),
        value: (item) => item.amount,
        show: (item) =>
          item.amount.toLocaleString(locale, {
            style: "currency",
            currency: item.currency,
          }),
        end: true,
      },
    ],
    [locale, moment, states, t],
  );
  const filters = useMemo<readonly Filter<Purchase>[]>(
    () => [
      {
        id: "status",
        label: t("State", "Состояние"),
        options: Object.entries(states).map(([id, name]) => ({
          id,
          label: name,
          match: (item) => item.status === id,
        })),
      },
    ],
    [states, t],
  );
  async function receipts(items: readonly Purchase[]) {
    try {
      for (const { id } of items) {
        const { number, data } = await api.receipt(id);
        const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
        saveFile(
          new Blob([bytes], { type: "application/pdf" }),
          `${number}.pdf`,
        );
      }
    } catch (error) {
      report(error, () => void receipts(items));
    }
  }
  const paid = (item: Purchase) => item.status === "paid";
  return (
    <Section title={t("Purchases and receipts", "Покупки и чеки")}>
      <div data-setting="purchases">
        <Loaded source={list}>
          {({ items }) => (
            <Records
              id="purchases"
              label={t("Purchases and receipts", "Покупки и чеки")}
              items={items}
              keyOf={rowKey}
              nameOf={(item) => item.pack}
              text={(item) => `${item.pack} ${item.reference} ${item.method}`}
              columns={columns}
              filters={filters}
              initial={{ sort: "date", down: true }}
              exportName="genyxo-purchases"
              menu={(item) => [
                {
                  label: t("Save the receipt", "Сохранить чек"),
                  icon: "download",
                  disabled: !paid(item),
                  onSelect: () => void receipts([item]),
                },
                {
                  label: t(
                    "Copy the payment number",
                    "Скопировать номер платежа",
                  ),
                  icon: "copy",
                  disabled: !item.reference,
                  onSelect: () =>
                    void navigator.clipboard.writeText(item.reference),
                },
              ]}
              bulk={[
                {
                  label: t("Save receipts", "Сохранить чеки"),
                  icon: "download",
                  allow: paid,
                  run: (picked) => void receipts(picked),
                },
              ]}
              empty={t("No purchases yet", "Покупок пока нет")}
            />
          )}
        </Loaded>
      </div>
    </Section>
  );
}

export function Billing() {
  const { t, locale } = usePreferences();
  const { credits } = useWorkspace();
  const { lowCredits } = useOwn();
  const low = t("Low balance warning", "Предупреждать о низком балансе");
  return (
    <>
      <Section
        note={t(
          "Payment details are entered only on the site.",
          "Платёжные данные вводятся только на сайте.",
        )}
      >
        <Setting
          id="balance"
          label={t("Balance", "Баланс")}
          note={t("Credits for requests to AI", "Кредиты на запросы к ИИ")}
        >
          <span className="gx-value">
            <b className="gx-balance gx-secret">
              {credits?.toLocaleString(locale, { maximumFractionDigits: 1 }) ??
                "—"}
            </b>
            <Button
              tone="primary"
              icon="external"
              onClick={() => openExternal(shop)}
            >
              {t("Top up", "Пополнить")}
            </Button>
          </span>
        </Setting>
        <Setting id="low" label={low}>
          <Select
            label={low}
            value={String(lowCredits)}
            onChange={(value) => changeOwn({ lowCredits: Number(value) })}
            options={lowMarks.map((mark) => ({
              id: String(mark),
              label: mark
                ? t(`Less than ${mark} credits`, `Меньше ${mark} кредитов`)
                : t("Never", "Никогда"),
            }))}
          />
        </Setting>
      </Section>
      <div className="gx-secret gx-stack">
        <Purchases />
        <Transactions />
      </div>
    </>
  );
}

export function Referrals() {
  const { t, locale } = usePreferences();
  const source = useRemote(api.referrals);
  return (
    <Section
      note={t(
        "The reward comes with the first top-up of the person you invite.",
        "Награда приходит за первое пополнение приглашённого человека.",
      )}
    >
      <Loaded source={source} rows={3}>
        {(data) => (
          <>
            <Setting
              id="invite"
              label={t("Invitation link", "Ссылка-приглашение")}
              tall
            >
              <span className="gx-copy-line">
                <input
                  className="gx-input"
                  readOnly
                  value={data.link}
                  aria-label={t("Invitation link", "Ссылка-приглашение")}
                  onFocus={(event) => event.target.select()}
                />
                <CopyButton value={() => data.link} />
              </span>
            </Setting>
            <Setting label={t("People invited", "Приглашено людей")}>
              <b className="gx-balance">{data.invited}</b>
            </Setting>
            <Setting label={t("Earned", "Заработано")}>
              <b className="gx-balance">
                {data.balance.toLocaleString(locale, {
                  maximumFractionDigits: 2,
                })}
              </b>
            </Setting>
          </>
        )}
      </Loaded>
    </Section>
  );
}
