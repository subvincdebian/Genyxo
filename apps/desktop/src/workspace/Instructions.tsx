import { useCallback, useState } from "react";
import { api } from "./api";
import { codeApi, type CodeProject } from "./code-api";
import { guideFiles, readGuides, type GuideFile } from "./folder-guide";
import { MAX_OWN, saveFolderNotes, useFolderNotes } from "./folder-notes";
import { usePreferences } from "./preferences-context";
import { Button, Dialog, Loading, Problem, Segments, useFeedback } from "./ui";
import { useExplain } from "./use-code-explain";
import { useRemote } from "./use-remote";
import { commandKey } from "./platform";

type Tab = "folder" | "own" | "all";

function Sheet({
  label,
  hint,
  value,
  limit,
  placeholder,
  onSave,
}: {
  label: string;
  hint: string;
  value: string;
  limit: number;
  placeholder: string;
  onSave: (value: string) => Promise<boolean>;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);
  const dirty = text.trim() !== value.trim();
  return (
    <form
      className="gx-sheet"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void onSave(text).then((saved) => {
          setBusy(false);
          if (saved) notify(t("Saved", "Сохранено"));
        });
      }}
    >
      <p>{hint}</p>
      <textarea
        className="gx-input"
        data-autofocus
        rows={13}
        spellCheck={false}
        maxLength={limit}
        value={text}
        placeholder={placeholder}
        aria-label={label}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (commandKey(event) && event.code === "KeyS") {
            event.preventDefault();
            if (dirty) event.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <footer className="gx-dialog-actions">
        <Button disabled={!dirty || busy} onClick={() => setText(value)}>
          {t("Reset", "Вернуть")}
        </Button>
        <Button tone="primary" type="submit" busy={busy} disabled={!dirty}>
          {t("Save", "Сохранить")}
        </Button>
      </footer>
    </form>
  );
}

function FolderFile({ project }: { project: CodeProject }) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const load = useCallback(() => readGuides(codeApi, project.id), [project.id]);
  const { data, error, reload } = useRemote(load);
  const [picked, setPicked] = useState<string | null>(null);
  if (error !== null)
    return <Problem text={explain(error)} onRetry={() => void reload()} />;
  if (!data) return <Loading rows={8} shape="lines" />;
  const file: GuideFile = data.find((item) => item.path === picked) ??
    data[0] ?? { path: guideFiles[0], content: "", digest: null };
  return (
    <>
      {data.length > 1 && (
        <Segments
          label={t("File", "Файл")}
          value={file.path}
          options={data.map(({ path }) => ({ id: path, label: path }))}
          onChange={setPicked}
        />
      )}
      <Sheet
        key={`${file.path}:${file.digest}`}
        label={t("Project instructions", "Инструкции проекта")}
        hint={
          file.digest
            ? t(
                `The file ${file.path} in the folder. Everyone working on the project sees it.`,
                `Файл ${file.path} в папке. Его видят все, кто работает над проектом.`,
              )
            : t(
                `Saving creates ${file.path} in the folder. Everyone working on the project will see it.`,
                `После сохранения в папке появится ${file.path}. Его увидят все, кто работает над проектом.`,
              )
        }
        value={file.content}
        limit={100_000}
        placeholder={t(
          "How to build and test, code style, what not to touch",
          "Как собирать и проверять, стиль кода, что не трогать",
        )}
        onSave={async (content) => {
          try {
            await codeApi.write(project.id, file.path, content, file.digest);
            await reload();
            return true;
          } catch (reason) {
            notify(explain(reason), { tone: "error" });
            return false;
          }
        }}
      />
    </>
  );
}

function OwnRules({ project }: { project: CodeProject }) {
  const { t } = usePreferences();
  const { own } = useFolderNotes(project.id);
  return (
    <Sheet
      key={own}
      label={t("Only for me", "Только для меня")}
      hint={t(
        "Only for your agent in this folder. Kept on this computer and never gets into the project files.",
        "Только для вашего агента в этой папке. Хранится на этом компьютере и не попадает в файлы проекта.",
      )}
      value={own}
      limit={MAX_OWN}
      placeholder={t(
        "Explain in simple words, run the tests after each edit",
        "Объясняй простыми словами, после каждой правки запускай тесты",
      )}
      onSave={(next) => {
        saveFolderNotes(project.id, { own: next.trim() });
        return Promise.resolve(true);
      }}
    />
  );
}

function CommonRules() {
  const { t, explain } = usePreferences();
  const { report } = useFeedback();
  const { data, error, change, reload } = useRemote(api.preferences);
  if (error !== null)
    return <Problem text={explain(error)} onRetry={() => void reload()} />;
  if (!data) return <Loading rows={8} shape="lines" />;
  return (
    <Sheet
      key={data.customInstructions}
      label={t("Everywhere", "Везде")}
      hint={t(
        "For all your chats and folders, on the site and here. Kept in your account.",
        "Для всех ваших чатов и папок, на сайте и здесь. Хранится в вашем аккаунте.",
      )}
      value={data.customInstructions}
      limit={4_000}
      placeholder={t(
        "Answer briefly, show code in TypeScript",
        "Отвечай коротко, код показывай на TypeScript",
      )}
      onSave={async (value) => {
        try {
          const saved = await api.savePreferences({
            customInstructions: value.trim(),
          });
          change(() => saved);
          return true;
        } catch (reason) {
          report(reason);
          return false;
        }
      }}
    />
  );
}

export function InstructionsDialog({
  project,
  onClose,
}: {
  project: CodeProject | null;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const [tab, setTab] = useState<Tab>(project?.trusted ? "folder" : "all");
  return (
    <Dialog
      title={t("Instructions", "Инструкции")}
      className="gx-guide"
      onClose={onClose}
    >
      {() => (
        <>
          {project?.trusted && (
            <Segments
              label={t("Whose instructions", "Чьи инструкции")}
              value={tab}
              options={[
                {
                  id: "folder",
                  label: t("Everyone in the project", "Для всех в проекте"),
                },
                { id: "own", label: t("Only for me", "Только для меня") },
                { id: "all", label: t("Everywhere", "Везде") },
              ]}
              onChange={setTab}
            />
          )}
          {project && tab === "folder" && <FolderFile project={project} />}
          {project && tab === "own" && <OwnRules project={project} />}
          {tab === "all" && <CommonRules />}
        </>
      )}
    </Dialog>
  );
}
