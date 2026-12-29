import { useEffect } from "react";
import { api } from "../api";
import type { DiskState } from "../disk-files";
import { usePreferences } from "../preferences-context";
import { Button, IconButton, useFeedback } from "../ui";
import { useRemote } from "../use-remote";
import { Loaded, Section, Setting } from "./parts";

const LOOK = 700;

export function DiskFiles() {
  const { t } = usePreferences();
  const { report, notify } = useFeedback();
  const source = useRemote(api.disk.state);
  const { data, reload, change } = source;
  const busy = data?.busy ?? false;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => void reload(), LOOK);
    return () => clearInterval(timer);
  }, [busy, reload]);
  const put = (next: DiskState | null) => next && change(() => next);
  const add = () =>
    void api.disk
      .add()
      .then(put, (error: unknown) =>
        error === "denied"
          ? notify(
              t(
                "Choose a folder on this computer, not on the network.",
                "Выберите папку на этом компьютере, а не в сети.",
              ),
              { tone: "error" },
            )
          : error === "full"
            ? notify(t("Up to 12 folders.", "До 12 папок."), { tone: "error" })
            : report(error),
      );
  const count = (files: number, unread: number) =>
    unread
      ? t(
          `Files: ${files}, found by name only: ${unread}`,
          `Файлы: ${files}, только по названию: ${unread}`,
        )
      : t(`Files: ${files}`, `Файлы: ${files}`);
  return (
    <Section
      title={t("Files on this computer", "Файлы на компьютере")}
      note={t(
        "The search index stays on this computer. With “My files” on, Genyxo receives only the fragments that match your question.",
        "Указатель для поиска остаётся на компьютере. Когда включено «Мои файлы», Genyxo получает только фрагменты, подходящие к вопросу.",
      )}
    >
      <Loaded source={source} rows={1}>
        {({ folders, done, total }) => (
          <>
            {folders.map((folder) => (
              <Setting
                key={folder.id}
                label={folder.name}
                note={
                  <span title={folder.path}>
                    {folder.missing
                      ? t("The folder is not available", "Папка недоступна")
                      : count(folder.files, folder.unread)}
                  </span>
                }
              >
                <IconButton
                  icon="trash"
                  label={t(
                    `Stop searching in ${folder.name}`,
                    `Не искать в ${folder.name}`,
                  )}
                  onClick={() =>
                    void api.disk.remove(folder.id).then(put, report)
                  }
                />
              </Setting>
            ))}
            <Setting
              id="disk-files"
              label={
                busy
                  ? t("Reading files", "Читаю файлы")
                  : t("Folders to search in", "Папки для поиска")
              }
              note={
                busy && total
                  ? t(`${done} of ${total}`, `${done} из ${total}`)
                  : t(
                      "PDF, Word, Excel, PowerPoint and text",
                      "PDF, Word, Excel, PowerPoint и текст",
                    )
              }
            >
              <Button icon="plus" onClick={add}>
                {t("Add a folder", "Добавить папку")}
              </Button>
            </Setting>
          </>
        )}
      </Loaded>
    </Section>
  );
}
