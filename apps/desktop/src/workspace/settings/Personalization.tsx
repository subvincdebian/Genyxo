import { useState } from "react";
import { setKeepsDocuments, useKeepsDocuments } from "../chat-documents";
import {
  answerLanguages,
  type InstructionSet,
  type Preferences,
} from "../contracts";
import { usePreferences } from "../preferences-context";
import { Button, Icon, Menu, Switch, useFeedback } from "../ui";
import { MemoryFacts } from "./MemoryFacts";
import { Loaded, Section, Select, Setting, SubLink } from "./parts";
import { usePlace } from "./place";
import { TextDialog } from "./TextDialog";
import { useAccountPrefs } from "./use-account-prefs";

function Instructions({
  preferences,
  onSave,
}: {
  preferences: Preferences;
  onSave: (patch: Partial<Preferences>) => Promise<unknown>;
}) {
  const { t } = usePreferences();
  const [value, setValue] = useState(preferences.customInstructions);
  const [saving, setSaving] = useState(false);
  const dirty = value.trim() !== preferences.customInstructions.trim();
  return (
    <form
      className="gx-field gx-set-form"
      data-setting="instructions"
      onSubmit={(event) => {
        event.preventDefault();
        setSaving(true);
        void onSave({ customInstructions: value.trim() }).finally(() =>
          setSaving(false),
        );
      }}
    >
      <label htmlFor="gx-instructions">
        {t("Instructions for Genyxo", "Инструкции для Genyxo")}
      </label>
      <textarea
        id="gx-instructions"
        className="gx-input"
        rows={5}
        maxLength={1_500}
        value={value}
        placeholder={t(
          "Answer briefly, show code in TypeScript",
          "Отвечай коротко, код показывай на TypeScript",
        )}
        onChange={(event) => setValue(event.target.value)}
      />
      {dirty && (
        <div className="gx-field-actions">
          <Button onClick={() => setValue(preferences.customInstructions)}>
            {t("Reset", "Вернуть")}
          </Button>
          <Button tone="primary" type="submit" busy={saving}>
            {t("Save", "Сохранить")}
          </Button>
        </div>
      )}
    </form>
  );
}

const MAX_SETS = 20;
function Sets({
  preferences,
  onSave,
}: {
  preferences: Preferences;
  onSave: (patch: Partial<Preferences>) => Promise<unknown>;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const [editing, setEditing] = useState<InstructionSet | "new" | null>(null);
  const { instructionSets: sets, customInstructions } = preferences;
  const title = t("Instruction sets", "Наборы инструкций");
  const put = (next: readonly InstructionSet[]) =>
    onSave({ instructionSets: next });
  const remove = (item: InstructionSet) =>
    void put(sets.filter(({ id }) => id !== item.id)).then(() =>
      notify(t("Set deleted", "Набор удалён"), {
        action: { label: t("Undo", "Отменить"), run: () => void put(sets) },
      }),
    );
  return (
    <Section
      title={title}
      note={
        preferences.full
          ? t(
              "Choose a set, and its text becomes the instructions for all chats.",
              "Выберите набор, и его текст станет инструкциями для всех чатов.",
            )
          : t(
              "Sets will start working after the Genyxo server is updated.",
              "Наборы заработают после обновления сервера Genyxo.",
            )
      }
      action={
        <Button
          icon="plus"
          disabled={sets.length >= MAX_SETS || !preferences.full}
          onClick={() => setEditing("new")}
        >
          {t("Save as a set", "Сохранить как набор")}
        </Button>
      }
    >
      <div data-setting="sets" role="radiogroup" aria-label={title}>
        {sets.map((item) => (
          <div key={item.id} className="gx-setting gx-set-pick">
            <button
              type="button"
              role="radio"
              aria-checked={item.text === customInstructions}
              onClick={() => void onSave({ customInstructions: item.text })}
            >
              <Icon name="check" />
              <span>
                {item.name}
                <small>{item.text}</small>
              </span>
            </button>
            <Menu
              className="gx-icon-button"
              label={t(`Actions: ${item.name}`, `Действия: ${item.name}`)}
              trigger={<Icon name="more" />}
              items={[
                {
                  label: t("Rename", "Переименовать"),
                  icon: "pencil",
                  onSelect: () => setEditing(item),
                },
                {
                  label: t(
                    "Write the current text here",
                    "Записать сюда текущий текст",
                  ),
                  icon: "check",
                  disabled:
                    !customInstructions || item.text === customInstructions,
                  onSelect: () =>
                    void put(
                      sets.map((row) =>
                        row.id === item.id
                          ? { ...row, text: customInstructions }
                          : row,
                      ),
                    ),
                },
                {
                  label: t("Duplicate", "Создать копию"),
                  icon: "copy",
                  disabled: sets.length >= MAX_SETS,
                  onSelect: () =>
                    void put([
                      ...sets,
                      {
                        ...item,
                        id: crypto.randomUUID(),
                        name: t(
                          `${item.name} (copy)`,
                          `${item.name} (копия)`,
                        ).slice(0, 60),
                      },
                    ]),
                },
                "-",
                {
                  label: t("Delete", "Удалить"),
                  icon: "trash",
                  danger: true,
                  onSelect: () => remove(item),
                },
              ]}
            />
          </div>
        ))}
        {!sets.length && (
          <p className="gx-set-empty">
            {t(
              "For example, one set for work and one for study",
              "Например, один набор для работы, другой для учёбы",
            )}
          </p>
        )}
      </div>
      {editing && (
        <TextDialog
          title={t("Set name", "Название набора")}
          label={t("Set name", "Название набора")}
          value={editing === "new" ? "" : editing.name}
          check={() =>
            editing === "new" && !customInstructions
              ? t(
                  "First write and save the instructions above.",
                  "Сначала напишите и сохраните инструкции выше.",
                )
              : null
          }
          onClose={() => setEditing(null)}
          onSave={(name) =>
            void put(
              editing === "new"
                ? [
                    ...sets,
                    { id: crypto.randomUUID(), name, text: customInstructions },
                  ]
                : sets.map((row) =>
                    row.id === editing.id ? { ...row, name } : row,
                  ),
            )
          }
        />
      )}
    </Section>
  );
}

export function Personalization() {
  const { t } = usePreferences();
  const { sub } = usePlace();
  const keeps = useKeepsDocuments();
  const { source: preferences, save } = useAccountPrefs();
  if (sub === "facts") return <MemoryFacts />;
  if (!preferences.data)
    return (
      <Loaded source={preferences} rows={4}>
        {() => null}
      </Loaded>
    );
  const { data } = preferences;
  const answers = t("Answer language", "Язык ответов");
  const memory = t("Memory", "Память");
  const documents = t(
    "Agent documents in the library",
    "Документы агента в библиотеке",
  );
  const languages: Record<(typeof answerLanguages)[number], string> = {
    auto: t("As in the question", "Как в вопросе"),
    en: "English",
    uk: "Українська",
    es: "Español",
    de: "Deutsch",
    fr: "Français",
  };
  return (
    <>
      <Section>
        <Instructions
          key={data.customInstructions}
          preferences={data}
          onSave={save}
        />
        <Setting id="answers" label={answers}>
          <Select
            label={answers}
            value={data.responseLanguage}
            onChange={(responseLanguage) => void save({ responseLanguage })}
            options={answerLanguages.map((id) => ({
              id,
              label: languages[id],
            }))}
          />
        </Setting>
      </Section>
      <Sets preferences={data} onSave={save} />
      <Section title={memory}>
        <Setting
          id="memory"
          label={memory}
          note={t(
            "Genyxo keeps facts from chats and uses them in new answers",
            "Genyxo запоминает факты из чатов и учитывает их в новых ответах",
          )}
        >
          <Switch
            label={memory}
            checked={data.memory}
            onChange={(value) => void save({ memory: value })}
          />
        </Setting>
        <SubLink
          id="facts"
          to="facts"
          label={t("Facts", "Факты")}
          note={t(
            "See, add, change and delete",
            "Посмотреть, добавить, изменить и удалить",
          )}
        />
      </Section>
      <Section title={t("Library", "Библиотека")}>
        <Setting
          id="documents"
          label={documents}
          note={t(
            "PDF, Word, Excel and other documents from your folders are copied to the library. Code stays on this computer",
            "PDF, Word, Excel и другие документы из ваших папок копируются в библиотеку. Код остаётся на компьютере",
          )}
        >
          <Switch
            label={documents}
            checked={keeps}
            onChange={setKeepsDocuments}
          />
        </Setting>
      </Section>
    </>
  );
}
