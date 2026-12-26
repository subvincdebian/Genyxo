import { useEffect, useMemo, useState } from "react";
import { useChat } from "./app-context";
import { codeStore } from "./code-instance";
import { usePreferences } from "./preferences-context";
import { startPhone, stopPhone, usePhone } from "./phone-link";
import { qrCode, qrPath } from "./qr";
import { Button, Dialog, Icon, IconButton, Problem, Spinner } from "./ui";

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

function Code({ url }: { url: string }) {
  const { t } = usePreferences();
  const grid = useMemo(() => qrCode(url), [url]);
  const size = grid.length + 8;
  return (
    <svg
      className="gx-qr"
      viewBox={`-4 -4 ${size} ${size}`}
      role="img"
      aria-label={t("QR code for the phone", "QR-код для телефона")}
    >
      <path d={qrPath(grid)} />
    </svg>
  );
}

export function PhoneDialog({
  chatKey,
  title,
  onClose,
}: {
  chatKey: string;
  title: string;
  onClose: () => void;
}) {
  const { t, explain, locale } = usePreferences();
  const link = usePhone(chatKey);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(link === null);
  const now = useNow(link !== null && !link.paired);
  const full = codeStore.get(chatKey)?.project?.mode === "full";
  const left = link
    ? Math.max(0, Math.floor((link.codeUntil - now) / 1_000))
    : 0;

  async function invite() {
    setBusy(true);
    setError(null);
    try {
      await startPhone(chatKey, title);
    } catch (reason) {
      setError(reason);
    }
    setBusy(false);
  }
  useEffect(() => {
    if (link) return;
    let current = true;
    startPhone(chatKey, title)
      .catch((reason: unknown) => current && setError(reason))
      .finally(() => current && setBusy(false));
    return () => {
      current = false;
    };
  }, []);

  return (
    <Dialog
      title={t("Continue on the phone", "Продолжить на телефоне")}
      className="gx-phone"
      onClose={onClose}
    >
      {(close) => (
        <>
          {error !== null ? (
            <Problem text={explain(error)} onRetry={() => void invite()} />
          ) : link?.paired ? (
            <div className="gx-phone-on">
              <span data-online={link.online}>
                <Icon name="phone" />
              </span>
              <strong>
                {link.online
                  ? t("The phone is connected", "Телефон подключён")
                  : t("Restoring the connection…", "Восстанавливаем связь…")}
              </strong>
              <p>
                {t(
                  "Read answers, write and decide on the agent's steps from the phone. Keep the computer on and Genyxo open.",
                  "С телефона можно читать ответы, писать и решать шаги агента. Не выключайте компьютер и не закрывайте Genyxo.",
                )}
              </p>
            </div>
          ) : (
            <div className="gx-phone-pair">
              <div className="gx-qr-frame" data-stale={!busy && !left}>
                {busy && !link ? <Spinner /> : link && <Code url={link.url} />}
                {link && !left && (
                  <Button
                    icon="retry"
                    tone="primary"
                    busy={busy}
                    onClick={() => void invite()}
                  >
                    {t("New code", "Новый код")}
                  </Button>
                )}
              </div>
              <ol>
                <li>
                  {t(
                    "Point the phone camera at the code.",
                    "Наведите камеру телефона на код.",
                  )}
                </li>
                <li>
                  {t(
                    "Sign in with the same Genyxo account.",
                    "Войдите в тот же аккаунт Genyxo.",
                  )}
                </li>
                <li>
                  {t(
                    "Continue this chat on the site.",
                    "Продолжайте этот чат на сайте.",
                  )}
                </li>
              </ol>
              <p aria-live="off">
                {left
                  ? t(
                      `The code works once, ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} left`,
                      `Код одноразовый, осталось ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`,
                    )
                  : link && t("The code has expired", "Время кода вышло")}
              </p>
            </div>
          )}
          {link && full && (
            <p className="gx-note is-warning">
              {t(
                "This folder has full access: messages from the phone will also run without questions.",
                "У папки полный доступ: задания с телефона тоже выполнятся без вопросов.",
              )}
            </p>
          )}
          {link && (
            <footer className="gx-dialog-actions">
              <small>
                {t("Turns off by itself at", "Само выключится в")}{" "}
                {new Date(link.until).toLocaleTimeString(locale, {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </small>
              <Button
                tone="danger"
                onClick={() => {
                  void stopPhone(chatKey);
                  close();
                }}
              >
                {t("Turn off", "Отключить")}
              </Button>
            </footer>
          )}
        </>
      )}
    </Dialog>
  );
}

export function PhoneBadge({
  chatKey,
  title,
}: {
  chatKey: string;
  title: string;
}) {
  const { t } = usePreferences();
  const link = usePhone(chatKey);
  const chat = useChat(chatKey);
  const [open, setOpen] = useState(false);
  if (!chat || (!link && !open)) return null;
  return (
    <>
      {link && (
        <IconButton
          icon="phone"
          className="gx-phone-badge"
          data-paired={link.paired}
          label={
            link.paired
              ? t("The phone is connected", "Телефон подключён")
              : t("Waiting for the phone", "Ждём телефон")
          }
          onClick={() => setOpen(true)}
        />
      )}
      {open && (
        <PhoneDialog
          chatKey={chatKey}
          title={title}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
