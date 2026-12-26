import { useState } from "react";
import {
  codeApi,
  type CodeProject,
  type CodeReview,
  type PullWay,
} from "./code-api";
import { usePreferences } from "./preferences-context";
import { Button, Dialog, Switch, useFeedback } from "./ui";
import { useExplain } from "./use-code-explain";

const branchOf = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .slice(0, 48)
    .replace(/^-+|-+$/g, "") || "changes";

export function Lines({
  added,
  removed,
}: {
  added: number | null;
  removed: number | null;
}) {
  const { locale } = usePreferences();
  if (added === null && removed === null) return null;
  return (
    <span className="gx-lines">
      <b>+{(added ?? 0).toLocaleString(locale)}</b>
      <i>−{(removed ?? 0).toLocaleString(locale)}</i>
    </span>
  );
}

export function CreatePull({
  project,
  review,
  way,
  suggested,
  onDone,
  onClose,
}: {
  project: CodeProject;
  review: CodeReview;
  way: PullWay;
  suggested: string;
  onDone: () => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const explain = useExplain();
  const { files, commits, base } = review;
  const main = review.branch === base;
  const [title, setTitle] = useState(
    (commits[0] ?? suggested).replace(/\s+/g, " ").trim().slice(0, 100),
  );
  const [named, setNamed] = useState<string | null>(null);
  const [body, setBody] = useState(
    commits.length > 1 ? commits.map((name) => `- ${name}`).join("\n") : "",
  );
  const [commit, setCommit] = useState(files.length > 0);
  const [busy, setBusy] = useState(false);
  const branch = main ? (named ?? branchOf(title)) : (review.branch ?? "");
  const ready =
    title.trim() !== "" && branch !== "" && (commit || commits.length > 0);
  const action =
    way === "manual"
      ? t("Send and open the site", "Отправить и открыть сайт")
      : way === "draft"
        ? t("Create draft", "Создать черновик")
        : t("Create PR", "Создать PR");
  const include = t(
    `Commit uncommitted files: ${files.length}`,
    `Закоммитить новые правки: ${files.length}`,
  );

  async function create(close: () => void) {
    setBusy(true);
    try {
      const { created } = await codeApi.createPull(project.id, {
        branch,
        title: title.trim(),
        body: body.trim(),
        commit,
        way,
      });
      notify(
        created
          ? t("The pull request is ready", "Pull request создан")
          : t(
              "The branch is sent. Finish the pull request in the browser.",
              "Ветка отправлена. Завершите pull request в браузере.",
            ),
      );
      close();
    } catch (error) {
      notify(explain(error), { tone: "error" });
      setBusy(false);
    }
    onDone();
  }

  return (
    <Dialog
      title={
        way === "draft"
          ? t("New draft pull request", "Новый черновик pull request")
          : t("New pull request", "Новый pull request")
      }
      className="gx-pull"
      onClose={onClose}
    >
      {(close) => (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (ready && !busy) void create(close);
          }}
        >
          <label className="gx-field">
            {t("Title", "Название")}
            <input
              className="gx-input"
              data-autofocus
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="gx-field">
            {t("Description", "Описание")}
            <textarea
              className="gx-input"
              rows={4}
              value={body}
              maxLength={10_000}
              placeholder={t(
                "What changed and how to check it",
                "Что изменилось и как это проверить",
              )}
              onChange={(event) => setBody(event.target.value)}
            />
          </label>
          <div className="gx-pull-way">
            {main ? (
              <label className="gx-field">
                {t("New branch", "Новая ветка")}
                <input
                  className="gx-input"
                  value={branch}
                  maxLength={200}
                  spellCheck={false}
                  onChange={(event) =>
                    setNamed(event.target.value.replace(/\s+/g, "-"))
                  }
                />
              </label>
            ) : (
              <span className="gx-field">
                {t("Branch", "Ветка")}
                <code>{branch}</code>
              </span>
            )}
            <span className="gx-field">
              {t("Into", "Куда")}
              <code>{base ?? "?"}</code>
            </span>
          </div>
          {files.length > 0 && (
            <div className="gx-pull-files">
              <div>
                <span>{include}</span>
                <Switch label={include} checked={commit} onChange={setCommit} />
              </div>
              {commit && (
                <ul>
                  {files.map((file) => (
                    <li key={file.path}>
                      <span title={file.path}>{file.path}</span>
                      <Lines added={file.added} removed={file.removed} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {commits.length > 0 && (
            <p className="gx-note">
              {t(
                `Commits already in the branch: ${commits.length}`,
                `Коммитов уже в ветке: ${commits.length}`,
              )}
            </p>
          )}
          <footer className="gx-dialog-actions">
            <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
            <Button tone="primary" type="submit" busy={busy} disabled={!ready}>
              {action}
            </Button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}
