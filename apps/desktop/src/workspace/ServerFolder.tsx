import { useCallback, useState } from "react";
import { includesText } from "./catalog-filters";
import {
  codeApi,
  CodeFailure,
  type CodeHosts,
  type CodeProject,
} from "./code-api";
import { usePreferences } from "./preferences-context";
import {
  Button,
  CopyButton,
  Dialog,
  Icon,
  IconButton,
  Loading,
  useFeedback,
} from "./ui";
import { useExplain } from "./use-code-explain";
import { useRemote } from "./use-remote";

function ServerForm({
  initial,
  onCancel,
  onHost,
}: {
  initial: string;
  onCancel: () => void;
  onHost: (host: string) => void;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const { data } = useRemote(codeApi.hosts);
  const [chosen, setChosen] = useState<CodeHosts | null>(null);
  const [address, setAddress] = useState(initial);
  const known = chosen ?? data;
  const found = (known?.hosts ?? []).filter((item) =>
    includesText(address, item.name, item.address ?? ""),
  );
  async function config(usual: boolean) {
    try {
      setChosen(await codeApi.sshConfig(usual));
    } catch (error) {
      notify(explain(error), { tone: "error" });
    }
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (address.trim()) onHost(address.trim());
      }}
    >
      <div className="gx-server-line">
        <input
          className="gx-input"
          data-autofocus
          value={address}
          placeholder="user@host:port"
          maxLength={200}
          spellCheck={false}
          autoComplete="off"
          aria-label={t("Server address", "Адрес сервера")}
          onChange={(event) => setAddress(event.target.value)}
        />
        <Button tone="primary" type="submit" disabled={!address.trim()}>
          {t("Connect", "Подключить")}
        </Button>
      </div>
      <p className="gx-server-config">
        <span title={known?.file ?? undefined}>
          {t("SSH config", "Настройки SSH")}:{" "}
          <code>{known?.file ?? "~/.ssh/config"}</code>
        </span>
        {known?.file && (
          <button type="button" onClick={() => void config(true)}>
            {t("Usual file", "Обычный файл")}
          </button>
        )}
        <button type="button" onClick={() => void config(false)}>
          {t("Choose a file…", "Выбрать файл…")}
        </button>
      </p>
      <div className="gx-server-list">
        {!known && <Loading rows={3} shape="nav" />}
        {found.map((item) => (
          <button
            key={item.name}
            type="button"
            className="gx-item"
            onClick={() => onHost(item.name)}
          >
            <Icon name="server" />
            <span className="gx-item-label">
              {item.name}
              {item.address && <small>{item.address}</small>}
            </span>
            <Icon name="right" />
          </button>
        ))}
        {known && !found.length && (
          <p className="gx-popover-empty">
            {known.hosts.length
              ? t(
                  "Not in the config. Press Connect to use this address.",
                  "В настройках такого нет. Нажмите «Подключить», чтобы открыть этот адрес.",
                )
              : t(
                  "No servers in this file yet. Enter an address above.",
                  "В этом файле пока нет серверов. Введите адрес выше.",
                )}
          </p>
        )}
      </div>
      <footer className="gx-dialog-actions">
        <p className="gx-field-note">
          {t(
            "Linux servers you already open with ssh. Your keys are used, a password is never asked.",
            "Linux-серверы, к которым вы уже подключаетесь через ssh. Работают ваши ключи, пароль не спрашивается.",
          )}
        </p>
        <Button onClick={onCancel}>{t("Cancel", "Отмена")}</Button>
      </footer>
    </form>
  );
}

export function ServerFolder({
  initial,
  onProject,
  onClose,
}: {
  initial: string | null;
  onProject: (project: CodeProject) => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const [host, setHost] = useState(initial);
  const [address, setAddress] = useState(initial ?? "");
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    async () => (host ? codeApi.folders(host, path) : null),
    [host, path],
  );
  const { data, error, loading, reload } = useRemote(load);
  const at = data?.path ?? "";
  const failure = error instanceof CodeFailure ? error.code : null;
  async function connect(close: () => void) {
    if (!host || !at) return;
    setBusy(true);
    try {
      onProject(await codeApi.connect(host, at));
      close();
    } catch (reason) {
      notify(explain(reason), { tone: "error" });
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={
        host
          ? t(`Folder on ${host}`, `Папка на ${host}`)
          : t("Connect a server", "Подключить сервер")
      }
      className="is-server"
      onClose={onClose}
    >
      {(close) =>
        host === null ? (
          <ServerForm
            initial={address}
            onCancel={close}
            onHost={(next) => {
              setAddress(next);
              setHost(next);
            }}
          />
        ) : (
          <>
            {error !== null ? (
              <div className="gx-error" role="alert">
                <p>{explain(error)}</p>
                {(failure === "host-key" || failure === "auth") && (
                  <p className="gx-shell-line">
                    <code>ssh {host}</code>
                    <CopyButton value={() => `ssh ${host}`} />
                  </p>
                )}
                <Button icon="retry" onClick={() => void reload()}>
                  {t("Try again", "Повторить")}
                </Button>
              </div>
            ) : (
              <>
                <p className="gx-server-path">
                  <IconButton
                    icon="back"
                    label={t("Up one level", "На уровень выше")}
                    disabled={loading || at === "/" || !at}
                    onClick={() =>
                      setPath(at.slice(0, at.lastIndexOf("/")) || "/")
                    }
                  />
                  <code>{at || "…"}</code>
                </p>
                <div className="gx-server-list">
                  {loading ? (
                    <Loading rows={6} shape="tree" />
                  ) : (
                    data?.folders.map((name) => (
                      <button
                        key={name}
                        type="button"
                        className="gx-item"
                        onClick={() =>
                          setPath(`${at === "/" ? "" : at}/${name}`)
                        }
                      >
                        <Icon name="folder" />
                        <span className="gx-item-label">{name}</span>
                        <Icon name="right" />
                      </button>
                    ))
                  )}
                  {!loading && data?.folders.length === 0 && (
                    <p className="gx-popover-empty">
                      {t("No folders inside", "Внутри нет папок")}
                    </p>
                  )}
                </div>
              </>
            )}
            <footer className="gx-dialog-actions">
              <Button
                onClick={() => {
                  setHost(null);
                  setPath("");
                }}
              >
                {t("Another server", "Другой сервер")}
              </Button>
              <Button
                tone="primary"
                busy={busy}
                disabled={loading || !at || error !== null}
                onClick={() => void connect(close)}
              >
                {t("Work here", "Работать здесь")}
              </Button>
            </footer>
          </>
        )
      }
    </Dialog>
  );
}
