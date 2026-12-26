import { useMemo, useState } from "react";
import type { Session } from "../account-records";
import { api } from "../api";
import { openExternal } from "../Markdown";
import { usePreferences } from "../preferences-context";
import { Button, Icon, Loading, Problem, useFeedback } from "../ui";
import { useRemote } from "../use-remote";
import { Loaded, Section, Setting, useDates } from "./parts";
import { Records, type Column, type Filter } from "./Records";
import { TextDialog } from "./TextDialog";

const providers: Readonly<Record<string, string>> = {
  google: "Google",
  github: "GitHub",
};
const site = "https://genyxo.com/profile#security";
const WEEK = 7 * 86_400_000;
const sessionKey = (item: Session) => item.id;
const onPhone = (item: Session) => /Android|iPhone|iPad/.test(item.device);

function useDeviceColumns() {
  const { t } = usePreferences();
  return useMemo(() => {
    const nameOf = (item: Session) =>
      item.name || item.device || t("Unknown device", "Неизвестное устройство");
    const device: Column<Session> = {
      id: "device",
      label: t("Device", "Устройство"),
      value: nameOf,
      show: (item) => (
        <span className="gx-cell">
          <Icon name={onPhone(item) ? "phone" : "computer"} />
          <span title={item.name ? item.device : undefined}>
            {nameOf(item)}
          </span>
        </span>
      ),
      fixed: true,
    };
    const ip: Column<Session> = {
      id: "ip",
      label: "IP",
      value: (item) => item.ip,
      show: (item) => <span className="gx-secret">{item.ip}</span>,
    };
    const kind: Filter<Session> = {
      id: "kind",
      label: t("Device", "Устройство"),
      options: [
        {
          id: "computer",
          label: t("Computer", "Компьютер"),
          match: (item) => !onPhone(item),
        },
        { id: "phone", label: t("Phone", "Телефон"), match: onPhone },
      ],
    };
    return { nameOf, device, ip, kind };
  }, [t]);
}

function Devices() {
  const { t } = usePreferences();
  const { report, notify, confirm } = useFeedback();
  const { ago, moment } = useDates();
  const { nameOf, device, ip, kind } = useDeviceColumns();
  const list = useRemote(api.sessions);
  const [renaming, setRenaming] = useState<Session | null>(null);
  const columns = useMemo<readonly Column<Session>[]>(
    () => [
      device,
      ip,
      {
        id: "used",
        label: t("Was active", "Активность"),
        value: (item) => item.lastUsedAt,
        show: (item) => (
          <time title={moment(item.lastUsedAt)}>{ago(item.lastUsedAt)}</time>
        ),
      },
      {
        id: "signed",
        label: t("Signed in", "Вход"),
        value: (item) => item.createdAt,
        show: (item) => moment(item.createdAt),
      },
    ],
    [ago, device, ip, moment, t],
  );
  const filters = useMemo<readonly Filter<Session>[]>(
    () => [
      kind,
      {
        id: "activity",
        label: t("Activity", "Активность"),
        options: [
          {
            id: "week",
            label: t("This week", "На этой неделе"),
            match: (item) => Date.now() - Date.parse(item.lastUsedAt) < WEEK,
          },
          {
            id: "old",
            label: t("Longer ago", "Давно"),
            match: (item) => Date.now() - Date.parse(item.lastUsedAt) >= WEEK,
          },
        ],
      },
    ],
    [kind, t],
  );
  const end = (items: readonly Session[]) =>
    confirm({
      title:
        items.length === 1
          ? t("End this session?", "Завершить этот сеанс?")
          : t(
              `End sessions: ${items.length}?`,
              `Завершить сеансы: ${items.length}?`,
            ),
      text: t(
        `${items.map(nameOf).join(", ")}. It will be necessary to sign in to Genyxo again.`,
        `${items.map(nameOf).join(", ")}. В Genyxo там придётся войти заново.`,
      ),
      action: t("End", "Завершить"),
      onConfirm: () => {
        const gone = new Set(items.map(sessionKey));
        list.change((data) => ({
          ...data,
          items: data.items.filter(({ id }) => !gone.has(id)),
        }));
        void Promise.allSettled(items.map(({ id }) => api.endSession(id))).then(
          (results) => {
            const failed = results.find(({ status }) => status === "rejected");
            if (failed?.status !== "rejected") return;
            report(failed.reason);
            void list.reload();
          },
        );
      },
    });
  async function rename(item: Session, name: string) {
    const put = (value: string | null) =>
      list.change((data) => ({
        ...data,
        items: data.items.map((row) =>
          row.id === item.id ? { ...row, name: value } : row,
        ),
      }));
    put(name || null);
    try {
      await api.renameSession(item.id, name);
      notify(t("Name saved", "Имя сохранено"));
    } catch (error) {
      put(item.name);
      report(error, () => void rename(item, name));
    }
  }
  return (
    <>
      <Loaded source={list}>
        {({ items }) => (
          <Records
            id="devices"
            label={t("Where you are signed in", "Где выполнен вход")}
            items={items}
            keyOf={sessionKey}
            nameOf={nameOf}
            text={(item) => `${nameOf(item)} ${item.device} ${item.ip}`}
            columns={columns}
            filters={filters}
            initial={{ sort: "used", down: true, hidden: ["signed"] }}
            onOpen={setRenaming}
            menu={(item) => [
              {
                label: t("Rename", "Переименовать"),
                icon: "pencil",
                onSelect: () => setRenaming(item),
              },
              {
                label: t("Copy the address", "Скопировать адрес"),
                icon: "copy",
                disabled: !item.ip,
                onSelect: () => void navigator.clipboard.writeText(item.ip),
              },
              "-",
              {
                label: t("End", "Завершить"),
                icon: "trash",
                danger: true,
                onSelect: () => end([item]),
              },
            ]}
            bulk={[
              {
                label: t("End", "Завершить"),
                icon: "trash",
                danger: true,
                run: end,
              },
            ]}
            empty={t("No other sessions", "Других сеансов нет")}
          />
        )}
      </Loaded>
      {renaming && (
        <TextDialog
          title={t("Name of the device", "Имя устройства")}
          label={t("Name of the device", "Имя устройства")}
          value={renaming.name ?? ""}
          placeholder={renaming.device}
          optional
          onSave={(name) => void rename(renaming, name)}
          onClose={() => setRenaming(null)}
        />
      )}
    </>
  );
}

function History() {
  const { t, explain } = usePreferences();
  const { moment } = useDates();
  const { nameOf, device, ip, kind } = useDeviceColumns();
  const first = useRemote(api.signIns);
  const [more, setMore] = useState<{
    items: readonly Session[];
    next: string | null;
  } | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const [error, setError] = useState<unknown>(null);
  const next = more ? more.next : (first.data?.next ?? null);
  const items = useMemo(
    () => [...(first.data?.items ?? []), ...(more?.items ?? [])],
    [first.data, more],
  );
  const columns = useMemo<readonly Column<Session>[]>(
    () => [
      device,
      ip,
      {
        id: "date",
        label: t("Date", "Дата"),
        value: (item) => item.createdAt,
        show: (item) => moment(item.createdAt),
      },
    ],
    [device, ip, moment, t],
  );
  const filters = useMemo(() => [kind], [kind]);
  async function load() {
    if (!next) return;
    setState("loading");
    try {
      const page = await api.signIns(next);
      setMore((now) => ({
        items: [...(now?.items ?? []), ...page.items],
        next: page.next,
      }));
      setState("idle");
    } catch (failure) {
      setError(failure);
      setState("failed");
    }
  }
  return (
    <Section title={t("Sign-in history", "История входов")}>
      <div data-setting="history">
        <Loaded source={first}>
          {() => (
            <Records
              id="sign-ins"
              label={t("Sign-in history", "История входов")}
              items={items}
              keyOf={sessionKey}
              nameOf={nameOf}
              text={(item) => `${nameOf(item)} ${item.ip}`}
              columns={columns}
              filters={filters}
              initial={{ sort: "date", down: true }}
              exportName="genyxo-sign-ins"
              more={
                next &&
                state === "idle" && (
                  <Button tone="plain" onClick={() => void load()}>
                    {t("Show more", "Показать ещё")}
                  </Button>
                )
              }
              empty={t("No sign-ins yet", "Входов пока не было")}
            />
          )}
        </Loaded>
        {state === "loading" && <Loading rows={2} shape="facts" />}
        {state === "failed" && (
          <Problem text={explain(error)} onRetry={() => void load()} />
        )}
      </div>
    </Section>
  );
}

export function Security() {
  const { t } = usePreferences();
  const { report, confirm } = useFeedback();
  const overview = useRemote(api.overview);
  const endAll = () =>
    confirm({
      title: t("Sign out everywhere?", "Выйти на всех устройствах?"),
      text: t(
        "Every device, including this app, will have to sign in again.",
        "Все устройства, включая это приложение, попросят войти заново.",
      ),
      action: t("Sign out everywhere", "Выйти везде"),
      onConfirm: () =>
        void api.endAllSessions().then(
          () => location.reload(),
          (error: unknown) => report(error),
        ),
    });
  return (
    <>
      <Section>
        <Loaded source={overview} rows={2}>
          {(data) => (
            <>
              <Setting
                id="password"
                label={t("Password", "Пароль")}
                note={
                  data.hasPassword
                    ? t(
                        "Set. It can be changed on the site",
                        "Задан. Сменить можно на сайте",
                      )
                    : t(
                        "Not set. It can be added on the site",
                        "Не задан. Добавить можно на сайте",
                      )
                }
              >
                <Button icon="external" onClick={() => openExternal(site)}>
                  {data.hasPassword
                    ? t("Change", "Изменить")
                    : t("Add", "Добавить")}
                </Button>
              </Setting>
              <Setting label={t("Ways to sign in", "Способы входа")}>
                <span className="gx-value">
                  {[
                    ...data.providers.map((name) => providers[name] ?? name),
                    ...(data.hasPassword ? [t("Email", "Почта")] : []),
                  ].join(", ") || "—"}
                </span>
              </Setting>
              <Setting label={t("Email confirmed", "Почта подтверждена")}>
                <span className="gx-value">
                  {data.emailVerified ? t("Yes", "Да") : t("No", "Нет")}
                </span>
              </Setting>
            </>
          )}
        </Loaded>
      </Section>
      <Section
        title={t("Where you are signed in", "Где выполнен вход")}
        note={t(
          "This app keeps its own sign-in and is not in the list.",
          "У этого приложения свой вход, его в списке нет.",
        )}
      >
        <div data-setting="sessions">
          <Devices />
        </div>
      </Section>
      <Section>
        <Setting
          id="everywhere"
          label={t("Sign out everywhere", "Выйти везде")}
          note={t(
            "If a device is lost or someone else knows the password",
            "Если устройство потеряно или пароль знает кто-то ещё",
          )}
        >
          <Button tone="danger" onClick={endAll}>
            {t("Sign out", "Выйти")}
          </Button>
        </Setting>
      </Section>
      <History />
    </>
  );
}
