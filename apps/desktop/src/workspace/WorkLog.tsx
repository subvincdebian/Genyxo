import { useEffect, useState, type ReactNode } from "react";
import { spentTime, stepCount } from "./chat-work";
import { useOwn } from "./own-settings";
import { usePreferences } from "./preferences-context";
import { Icon } from "./ui";

export function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function Elapsed({ since, before }: { since: string; before: number }) {
  const { t } = usePreferences();
  const now = useNow();
  const spent = before + now - Date.parse(since);
  return spent >= 1_000 ? <time>{spentTime(spent, t("en", "ru"))}</time> : null;
}

export function WorkLog({
  status,
  live,
  asking,
  since,
  spent,
  steps,
  children,
}: {
  status: ReactNode;
  live: boolean;
  asking: boolean;
  since: string | null;
  spent: number;
  steps: number;
  children: ReactNode;
}) {
  const { t } = usePreferences();
  const { work } = useOwn();
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [seen, setSeen] = useState(false);
  const open =
    asking || (chosen ?? (work === "open" || (work === "live" && live)));
  if (open && !seen) setSeen(true);
  const code = t("en", "ru");
  const time = spent >= 1_000 ? ` ${spentTime(spent, code)}` : "";
  const title = !steps
    ? time
      ? t(`Thought for${time}`, `Думал${time}`)
      : t("Reasoning", "Ход мыслей")
    : [
        time
          ? t(`Worked for${time}`, `Работал${time}`)
          : t("Work", "Ход работы"),
        stepCount(steps, code),
      ].join(" · ");
  return (
    <div className="gx-work" data-live={live || undefined}>
      <button
        type="button"
        className="gx-work-head"
        aria-expanded={open}
        disabled={asking}
        onClick={() => setChosen(!open)}
      >
        {status ? <span className="gx-working">{status}</span> : title}
        {status && since && <Elapsed since={since} before={spent} />}
        <Icon name="down" />
      </button>
      <div className="gx-fold" data-open={open} inert={!open}>
        <div>
          {(open || seen) && <div className="gx-work-flow">{children}</div>}
        </div>
      </div>
    </div>
  );
}
