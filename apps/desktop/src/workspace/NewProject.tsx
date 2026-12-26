import { useState } from "react";
import { codeApi, type CodeProject } from "./code-api";
import { usePreferences } from "./preferences-context";
import { ServerFolder } from "./ServerFolder";
import { Button, Dialog, Icon, IconButton, useFeedback } from "./ui";
import { useExplain } from "./use-code-explain";

const MOST = 6;

export function NewProject({
  onCreate,
  onClose,
}: {
  onCreate: (folders: readonly CodeProject[]) => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const [remote, setRemote] = useState(false);
  const [folders, setFolders] = useState<readonly CodeProject[]>([]);
  const [browsing, setBrowsing] = useState(false);
  const host = folders[0]?.host ?? null;
  const add = (next: CodeProject) =>
    setFolders((known) =>
      known.some((item) => item.id === next.id) ||
      (known[0] && known[0].host !== next.host)
        ? known
        : [...known, next],
    );
  async function pick() {
    if (remote) return setBrowsing(true);
    try {
      const next = await codeApi.open();
      if (next) add(next);
    } catch (error) {
      notify(explain(error), { tone: "error" });
    }
  }
  return (
    <>
      <Dialog
        title={t("New project", "Новый проект")}
        className="is-project"
        onClose={onClose}
      >
        {(close) => (
          <>
            <div
              className="gx-segment"
              role="radiogroup"
              aria-label={t("Where the folders are", "Где лежат папки")}
              data-second={remote}
            >
              {[false, true].map((item) => (
                <button
                  key={String(item)}
                  type="button"
                  role="radio"
                  aria-checked={remote === item}
                  onClick={() => {
                    if (item === remote) return;
                    setRemote(item);
                    setFolders([]);
                  }}
                >
                  <Icon name={item ? "server" : "computer"} />
                  {item
                    ? t("SSH server", "SSH-сервер")
                    : t("This computer", "Этот компьютер")}
                </button>
              ))}
            </div>
            <ul className="gx-parts">
              {folders.map((folder, index) => (
                <li key={folder.id}>
                  <Icon name="folder" />
                  <span className="gx-item-label">
                    {folder.name}
                    <small title={folder.path}>
                      {folder.host ? `${folder.host}: ` : ""}
                      {folder.path}
                    </small>
                  </span>
                  {index === 0 && (
                    <small className="gx-tag">{t("Main", "Основная")}</small>
                  )}
                  <IconButton
                    icon="close"
                    label={t(`Remove ${folder.name}`, `Убрать ${folder.name}`)}
                    onClick={() =>
                      setFolders(folders.filter((item) => item !== folder))
                    }
                  />
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="gx-add-part"
              data-autofocus
              data-first={folders.length === 0}
              disabled={folders.length >= MOST}
              onClick={() => void pick()}
            >
              <Icon name="plus" />
              <span>
                {folders.length
                  ? t("Add a folder", "Добавить папку")
                  : t("Choose a folder", "Выбрать папку")}
              </span>
              {!folders.length && (
                <small>
                  {t(
                    "You can add several: a site and its API, for example.",
                    "Можно добавить несколько: например, сайт и его API.",
                  )}
                </small>
              )}
            </button>
            <footer className="gx-dialog-actions">
              <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
              <Button
                tone="primary"
                disabled={!folders.length}
                onClick={() => {
                  onCreate(folders);
                  close();
                }}
              >
                {t("Create", "Создать")}
              </Button>
            </footer>
          </>
        )}
      </Dialog>
      {browsing && (
        <ServerFolder
          initial={host}
          onProject={add}
          onClose={() => setBrowsing(false)}
        />
      )}
    </>
  );
}
