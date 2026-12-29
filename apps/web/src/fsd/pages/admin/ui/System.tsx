"use client";
import { useState } from "react";
import {
  Button,
  staffApi,
  useFormat,
  useStaff,
  useStaffAction,
  useStaffQuery,
  useWords,
  type SystemState,
} from "@/features/admin";
import {
  Badge,
  Facts,
  Loaded,
  PageHead,
  Panel,
  portalStyles as styles,
} from "@/widgets/admin";

function Limits({ state }: { state: SystemState }) {
  const w = useWords();
  const format = useFormat();
  const { can } = useStaff();
  const { act, busy } = useStaffAction();
  const { serviceUsd, accountUsd, todayUsd } = state.spend;
  const [service, setService] = useState(serviceUsd ? String(serviceUsd) : "");
  const [account, setAccount] = useState(accountUsd ? String(accountUsd) : "");
  const clean = (value: string) =>
    value.replace(",", ".").replace(/[^\d.]/g, "");
  const wrong = [service, account].some(
    (value) => value !== "" && !/^\d{1,7}(\.\d{1,2})?$/.test(value),
  );
  const limit = (value: number) => (value ? format.money(value) : w("off"));
  return (
    <Panel title={w("spend_title")} note={w("spend_text")}>
      <div className={styles.stack}>
        <Facts
          rows={[
            { name: w("spent_today"), value: format.money(todayUsd) },
            { name: w("spend_service"), value: limit(serviceUsd) },
            { name: w("spend_account"), value: limit(accountUsd) },
          ]}
        />
        {can("spend.manage") && (
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              if (!wrong)
                void act(
                  "limits",
                  () =>
                    staffApi("spend-limits", {
                      method: "PUT",
                      body: {
                        serviceUsd: Number(service) || 0,
                        accountUsd: Number(account) || 0,
                      },
                    }),
                  w("saved"),
                );
            }}
          >
            <div className={styles.grid}>
              <label>
                {w("spend_service_usd")}
                <input
                  className={styles.input}
                  inputMode="decimal"
                  placeholder={w("off")}
                  value={service}
                  onChange={(event) => setService(clean(event.target.value))}
                />
              </label>
              <label>
                {w("spend_account_usd")}
                <input
                  className={styles.input}
                  inputMode="decimal"
                  placeholder={w("off")}
                  value={account}
                  onChange={(event) => setAccount(clean(event.target.value))}
                />
              </label>
            </div>
            <div className={styles.actions}>
              <Button
                type="submit"
                disabled={
                  wrong ||
                  ((Number(service) || 0) === serviceUsd &&
                    (Number(account) || 0) === accountUsd)
                }
                busy={busy === "limits"}
              >
                {w("save")}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Panel>
  );
}

export function System() {
  const w = useWords();
  const format = useFormat();
  const { act, busy } = useStaffAction();
  const system = useStaffQuery<SystemState>("system");
  const health = (ok: boolean) => (
    <Badge tone={ok ? "good" : "bad"}>
      {w(ok ? "works" : "does_not_work")}
    </Badge>
  );
  return (
    <>
      <PageHead
        title={w("nav_system")}
        note={
          system.data &&
          w("updated_at", { time: format.time(system.data.updatedAt) })
        }
      >
        <Button
          busy={system.isFetching}
          onClick={() => void system.refetch()}
        >
          {w("refresh")}
        </Button>
      </PageHead>
      <Loaded query={system}>
        {(data) => (
          <>
            <Panel title={w("health")}>
              <Facts
                rows={[
                  { name: w("database"), value: health(data.database) },
                  { name: w("cache"), value: health(data.cache) },
                  {
                    name: w("queue"),
                    value: data.queue ? health(data.queue.ok) : w("off"),
                  },
                  ...(data.queue
                    ? [
                        {
                          name: w("workers"),
                          value: format.count(data.queue.workers),
                        },
                        {
                          name: w("queue_waiting"),
                          value: format.count(
                            data.queue.waiting +
                              data.queue.active +
                              data.queue.delayed,
                          ),
                        },
                        {
                          name: w("queue_failed"),
                          value: format.count(data.queue.failed),
                        },
                      ]
                    : []),
                ]}
              />
            </Panel>
            <Limits
              key={`${data.spend.serviceUsd}:${data.spend.accountUsd}`}
              state={data}
            />
            <div className={styles.grid}>
              <Panel
                title={w("maintenance")}
                note={
                  data.maintenance
                    ? w("maintenance_at", {
                        date: format.moment(data.maintenance.at),
                      })
                    : w("maintenance_never")
                }
              >
                <ul className={styles.lines}>
                  {data.maintenance?.steps.map(({ name, ok, count }) => (
                    <li key={name}>
                      <span>{w(`step_${name}`)}</span>
                      <Badge tone={ok ? "good" : "bad"}>
                        {ok
                          ? count === null
                            ? w("done")
                            : format.count(count)
                          : w("failed")}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel
                title={w("alerts")}
                note={w("alerts_text")}
                actions={
                  <Button
                    busy={busy === "alert"}
                    disabled={!Object.values(data.alerts).some(Boolean)}
                    onClick={() =>
                      void act(
                        "alert",
                        () =>
                          staffApi("alerts/test", { method: "POST", body: {} }),
                        w("alert_sent"),
                      )
                    }
                  >
                    {w("alert_test")}
                  </Button>
                }
              >
                <ul className={styles.lines}>
                  {(["telegram", "email", "sentry"] as const).map((name) => (
                    <li key={name}>
                      <span>{w(`alert_${name}`)}</span>
                      <Badge tone={data.alerts[name] ? "good" : "calm"}>
                        {w(data.alerts[name] ? "set_up" : "not_set_up")}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel title={w("features")} note={w("features_text")}>
                <ul className={styles.lines}>
                  {data.features.map(({ name, on }) => (
                    <li key={name}>
                      <span>{w(`feature_${name}`)}</span>
                      <Badge tone={on ? "good" : "calm"}>
                        {w(on ? "set_up" : "not_set_up")}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>
          </>
        )}
      </Loaded>
    </>
  );
}
