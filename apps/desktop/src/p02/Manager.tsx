import { useState, type Dispatch } from "react";
import { Modal } from "./controls";
import type { Text } from "./preferences";
import type {
  QueueAction,
  QueueState,
  Limits,
  Profile,
} from "../queue/workspace";
type Props = { queue: QueueState; dispatch: Dispatch<QueueAction>; t: Text };
export function Performance({ queue: q, dispatch, t }: Props) {
  const change = (patch: Partial<Limits>) =>
    dispatch({ type: "limits", limits: { ...q.limits, ...patch } });
  return (
    <>
      <p>
        {t(
          "Preview limits apply only to this window. Cloud tasks do not use local slots.",
          "Лимиты предпросмотра действуют только в этом окне. Облачные задачи не занимают локальные слоты.",
        )}
      </p>
      <label className="setting">
        {t("Resource profile", "Профиль ресурсов")}
        <select
          value={q.custom ? "custom" : q.profile}
          onChange={(e) => {
            if (e.target.value === "custom") change({});
            else
              dispatch({ type: "profile", profile: e.target.value as Profile });
          }}
        >
          {["eco", "balanced", "performance", "custom"].map((s) => (
            <option key={s} value={s}>
              {s === "custom"
                ? t("Custom", "Свой")
                : s[0].toUpperCase() + s.slice(1)}
            </option>
          ))}
        </select>
      </label>
      {(["local", "browser", "build"] as const).map((k, i) => (
        <label className="setting" key={k}>
          {
            [
              t("Local agents", "Локальные агенты"),
              t("Browser sessions", "Сеансы браузера"),
              t("Concurrent builds", "Параллельные сборки"),
            ][i]
          }
          <select
            value={q.limits[k]}
            onChange={(e) => change({ [k]: Number(e.target.value) })}
          >
            {Array.from({ length: [8, 4, 2][i] }, (_, j) => (
              <option key={j + 1}>{j + 1}</option>
            ))}
          </select>
        </label>
      ))}
      <label className="setting">
        {t("Background indexing", "Индексация в фоне")}
        <select
          value={q.limits.indexing}
          onChange={(e) =>
            change({ indexing: e.target.value as Limits["indexing"] })
          }
        >
          {["minimal", "adaptive", "full"].map((v, i) => (
            <option key={v} value={v}>
              {t(v, ["Минимальная", "Адаптивная", "Полная"][i])}
            </option>
          ))}
        </select>
      </label>
      <p className="muted">
        {t(
          "Reducing a limit queues excess work; it never cancels a task.",
          "При уменьшении лимита лишние задачи ждут свободного слота, но не отменяются.",
        )}
      </p>
    </>
  );
}
export function Manager({
  metrics,
  queue: q,
  dispatch,
  t,
  performance,
  close,
}: Props & {
  metrics?: { cpu: number; ram: number; total: number };
  performance: () => void;
  close: () => void;
}) {
  const [stop, setStop] = useState<string | null>(null);
  const live = q.tasks.filter(
    (x) => x.status !== "cancelled" && x.status !== "done",
  );
  const statuses = {
    running: t("Running", "В работе"),
    queued: t("Queued", "В очереди"),
    paused: t("Paused", "На паузе"),
    done: t("Done", "Готово"),
    cancelled: t("Stopped", "Остановлена"),
  };
  const kinds = {
    local: t("Local agent", "Локальный агент"),
    browser: t("Browser", "Браузер"),
    build: t("Build", "Сборка"),
    cloud: t("Cloud", "Облако"),
  };
  return (
    <Modal
      title={t("Agent manager", "Диспетчер агентов")}
      close={close}
      closeLabel={t("Close", "Закрыть")}
      large
    >
      <div className="chips">
        <strong role="status">
          {q.tasks.filter((x) => x.status === "running").length}{" "}
          {t("running", "в работе")} ·{" "}
          {q.tasks.filter((x) => x.status === "queued").length}{" "}
          {t("queued", "в очереди")}
        </strong>
        <button data-initial onClick={performance}>
          {t("Performance", "Производительность")} ·{" "}
          {q.custom ? t("Custom", "Свой") : q.profile} →
        </button>
      </div>
      <div className="readout">
        {metrics ? (
          <>
            {t("Demo · Device load", "Пример · Загрузка устройства")}　CPU{" "}
            {metrics.cpu}%　RAM {metrics.ram} / {metrics.total} GB
          </>
        ) : (
          <>{t("Device load", "Загрузка устройства")}　CPU —　RAM —</>
        )}
      </div>
      <p className="muted">
        {t(
          "No device metrics or executors are connected.",
          "Метрики устройства и исполнители не подключены.",
        )}
      </p>
      {q.tasks.length === 0 ? (
        <p>{t("The queue is empty.", "Очередь пуста.")}</p>
      ) : (
        <>
          <div className="chips">
            <button
              disabled={!live.some((x) => x.status !== "paused")}
              onClick={() => dispatch({ type: "pauseAll" })}
            >
              {t("Pause all", "Все на паузу")}
            </button>
            <button
              disabled={!live.some((x) => x.status === "paused")}
              onClick={() => dispatch({ type: "resumeAll" })}
            >
              {t("Resume all", "Возобновить все")}
            </button>
            <button disabled={!live.length} onClick={() => setStop("*")}>
              {t("Stop all…", "Остановить все…")}
            </button>
          </div>
          <ul className="tasklist">
            {q.tasks.map((x) => (
              <li key={x.id}>
                <div>
                  <strong>{x.label}</strong>
                  <small>
                    {kinds[x.kind]} · {x.stage} · {statuses[x.status]}
                    {x.waitReason
                      ? " · " +
                        t("Waiting for a slot", "Ожидает слот") +
                        ": " +
                        kinds[x.waitReason]
                      : ""}
                  </small>
                </div>
                {["queued", "running", "paused"].includes(x.status) && (
                  <div className="chips">
                    <button
                      onClick={() =>
                        dispatch({
                          type: x.status === "paused" ? "resume" : "pause",
                          id: x.id,
                        })
                      }
                    >
                      {x.status === "paused"
                        ? t("Resume", "Продолжить")
                        : t("Pause", "Пауза")}
                    </button>
                    <button onClick={() => setStop(x.id)}>
                      {t("Stop…", "Остановить…")}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {stop !== null && (
        <Modal
          title={
            stop === "*"
              ? t("Stop all active tasks?", "Остановить все активные задачи?")
              : t("Stop this task?", "Остановить эту задачу?")
          }
          close={() => setStop(null)}
          closeLabel={t("Close", "Закрыть")}
        >
          <p>
            {stop === "*"
              ? t("All active tasks", "Все активные задачи")
              : q.tasks.find((x) => x.id === stop)?.label}
            .{" "}
            {t(
              "Previously written files will not be rolled back.",
              "Ранее записанные файлы не будут отменены.",
            )}
          </p>
          <div className="chips">
            <button data-initial onClick={() => setStop(null)}>
              {t("Keep running", "Не останавливать")}
            </button>
            <button
              onClick={() => {
                dispatch(
                  stop === "*"
                    ? { type: "cancelAll" }
                    : { type: "cancel", id: stop },
                );
                setStop(null);
              }}
            >
              {t("Confirm stop", "Подтвердить остановку")}
            </button>
          </div>
        </Modal>
      )}
    </Modal>
  );
}
