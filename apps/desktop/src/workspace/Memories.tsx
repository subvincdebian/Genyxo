import { useState, type FormEvent } from "react";
import { api } from "./api";
import {
  addFolderNote,
  MAX_NOTE,
  MAX_NOTES,
  saveFolderNotes,
  useFolderNotes,
} from "./folder-notes";
import { usePreferences } from "./preferences-context";
import {
  Button,
  Dialog,
  IconButton,
  Loading,
  Problem,
  Segments,
  Switch,
  useFeedback,
} from "./ui";
import { useRemote } from "./use-remote";

function Facts({
  items,
  full = false,
  onAdd,
  onForget,
  onEdit,
}: {
  items: readonly Readonly<{ id: number; text: string }>[];
  full?: boolean;
  onAdd: (text: string) => Promise<boolean>;
  onForget: (id: number) => void;
  onEdit?: (id: number, text: string) => void;
}) {
  const { t } = usePreferences();
  const [fact, setFact] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = fact.trim();
    if (!value) return;
    setFact("");
    void onAdd(value).then((saved) => !saved && setFact(value));
  };
  return (
    <>
      <form className="gx-inline-form" onSubmit={submit}>
        <input
          className="gx-input"
          value={fact}
          maxLength={MAX_NOTE}
          disabled={full}
          placeholder={
            full
              ? t("Memory is full", "Память заполнена")
              : t("Remember a fact", "Запомнить факт")
          }
          aria-label={t("Remember a fact", "Запомнить факт")}
          onChange={(event) => setFact(event.target.value)}
        />
        <Button type="submit" disabled={!fact.trim()}>
          {t("Add", "Добавить")}
        </Button>
      </form>
      {items.length > 0 && (
        <ul className="gx-memories">
          {items.map((item) => (
            <li key={item.id}>
              {editing === item.id && onEdit ? (
                <input
                  className="gx-input"
                  autoFocus
                  defaultValue={item.text}
                  maxLength={MAX_NOTE}
                  aria-label={t("Edit the note", "Изменить заметку")}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === "Escape") {
                      event.preventDefault();
                      event.currentTarget.value = item.text;
                      event.currentTarget.blur();
                    } else if (event.key === "Enter")
                      event.currentTarget.blur();
                  }}
                  onBlur={(event) => {
                    const next = event.currentTarget.value.trim();
                    setEditing(null);
                    if (next && next !== item.text) onEdit(item.id, next);
                  }}
                />
              ) : (
                <span>{item.text}</span>
              )}
              {onEdit && editing !== item.id && (
                <IconButton
                  icon="pencil"
                  label={t("Edit the note", "Изменить заметку")}
                  onClick={() => setEditing(item.id)}
                />
              )}
              <IconButton
                icon="trash"
                label={t("Forget", "Забыть")}
                onClick={() => onForget(item.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function AccountMemories() {
  const { explain } = usePreferences();
  const { notify } = useFeedback();
  const memories = useRemote(api.memories);
  const failed = (error: unknown) => notify(explain(error), { tone: "error" });
  if (!memories.data)
    return memories.error === null ? (
      <Loading rows={3} shape="lines" />
    ) : (
      <Problem
        text={explain(memories.error)}
        onRetry={() => void memories.reload()}
      />
    );
  return (
    <Facts
      items={memories.data.items.map(({ id, content }) => ({
        id,
        text: content,
      }))}
      onAdd={async (value) => {
        try {
          const item = await api.saveMemory({ content: value });
          memories.change((page) => ({
            ...page,
            items: [item, ...page.items.filter((row) => row.id !== item.id)],
          }));
          return true;
        } catch (error) {
          failed(error);
          return false;
        }
      }}
      onForget={(id) => {
        memories.change((page) => ({
          ...page,
          items: page.items.filter((row) => row.id !== id),
        }));
        void api.deleteMemory(id).catch((error: unknown) => {
          failed(error);
          void memories.reload();
        });
      }}
    />
  );
}

function FolderMemory({ id }: { id: string }) {
  const { t } = usePreferences();
  const kept = useFolderNotes(id);
  const label = t("Memory of this folder", "Память этой папки");
  return (
    <>
      <div className="gx-memory-switch">
        <p>
          {t(
            "The agent notes decisions and commands of the project and reads them in every new task. Kept on this computer.",
            "Агент сам записывает решения и команды проекта и читает их в каждой новой задаче. Хранится на этом компьютере.",
          )}
        </p>
        <Switch
          label={label}
          checked={kept.enabled}
          onChange={(enabled) => saveFolderNotes(id, { enabled })}
        />
      </div>
      {kept.enabled && (
        <Facts
          items={kept.notes}
          full={kept.notes.length >= MAX_NOTES}
          onAdd={(value) => Promise.resolve(addFolderNote(id, value))}
          onForget={(gone) =>
            saveFolderNotes(id, {
              notes: kept.notes.filter((note) => note.id !== gone),
            })
          }
          onEdit={(changed, text) =>
            saveFolderNotes(id, {
              notes: kept.notes.map((note) =>
                note.id === changed ? { ...note, text } : note,
              ),
            })
          }
        />
      )}
    </>
  );
}

function CommonMemory() {
  const { t, explain } = usePreferences();
  const { report } = useFeedback();
  const { data, error, change, reload } = useRemote(api.preferences);
  if (error !== null)
    return <Problem text={explain(error)} onRetry={() => void reload()} />;
  if (!data) return <Loading rows={3} shape="lines" />;
  const save = (memory: boolean) => {
    change((now) => ({ ...now, memory }));
    api.savePreferences({ memory }).catch((reason: unknown) => {
      change((now) => ({ ...now, memory: !memory }));
      report(reason, () => save(memory));
    });
  };
  return (
    <>
      <div className="gx-memory-switch">
        <p>
          {t(
            "Facts about you from all chats, on the site and here. Kept in your account.",
            "Факты о вас из всех чатов, на сайте и здесь. Хранятся в вашем аккаунте.",
          )}
        </p>
        <Switch
          label={t("Memory of all chats", "Память всех чатов")}
          checked={data.memory}
          onChange={save}
        />
      </div>
      {data.memory && <AccountMemories />}
    </>
  );
}

export function MemoryDialog({
  folder,
  onClose,
}: {
  folder: Readonly<{ id: string; name: string }> | null;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const [tab, setTab] = useState<"folder" | "all">(folder ? "folder" : "all");
  return (
    <Dialog
      title={t("Memory", "Память")}
      className="gx-guide"
      onClose={onClose}
    >
      {() => (
        <>
          {folder && (
            <Segments
              label={t("Whose memory", "Чья память")}
              value={tab}
              options={[
                { id: "folder", label: folder.name },
                { id: "all", label: t("All chats", "Все чаты") },
              ]}
              onChange={setTab}
            />
          )}
          {tab === "folder" && folder ? (
            <FolderMemory id={folder.id} />
          ) : (
            <CommonMemory />
          )}
        </>
      )}
    </Dialog>
  );
}
