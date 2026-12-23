import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Text } from "../p02/preferences";
import {
  ACCEPT,
  DIRECTORY_KEY,
  LIMIT,
  appendFiles,
  createProject,
  listenSession,
  makeBundle,
  openBundle,
  readDirectory,
  readDocument,
  searchFiles,
  session,
  sessionEpoch,
  type Document,
  type Project,
} from "./store";
import "./local-projects.css";

type View = "new" | "projects" | "find";
function directory() {
  try {
    return readDirectory(window.localStorage.getItem(DIRECTORY_KEY));
  } catch {
    throw Error("directory");
  }
}
function restore() {
  try {
    return { rows: directory(), available: true };
  } catch {
    return { rows: [] as Project[], available: false };
  }
}
function write(rows: Project[]) {
  try {
    window.localStorage.setItem(
      DIRECTORY_KEY,
      JSON.stringify({ version: 1, projects: rows }),
    );
  } catch {
    throw Error("save");
  }
}
function explain(e: unknown, t: Text) {
  switch (e instanceof Error ? e.message : "") {
    case "duplicate":
      return t(
        "That name is already in use. No existing content was replaced.",
        "Такое имя уже занято. Существующие данные не изменены.",
      );
    case "name":
      return t(
        "Use a project name of 1–80 characters without paths or control characters.",
        "Введите название длиной 1–80 символов, без путей и управляющих символов.",
      );
    case "limit":
      return t(
        "The selection exceeds a workspace limit. Nothing was imported.",
        "Выбор превышает лимит. Ничего не импортировано.",
      );
    case "file":
      return t(
        "Choose supported UTF-8 text files, up to 64 KiB each. Nothing was imported.",
        "Выберите поддерживаемые текстовые файлы UTF-8 до 64 КиБ. Ничего не импортировано.",
      );
    case "backup":
      return t(
        "This is not a supported Genyxo project backup.",
        "Этот файл не является резервной копией проекта Genyxo.",
      );
    case "directory":
      return t(
        "The saved project directory is unavailable. Existing data was not overwritten.",
        "Список проектов недоступен. Сохранённые данные не перезаписаны.",
      );
    case "changed":
      return t(
        "The project changed. Open it again before continuing.",
        "Проект изменился. Откройте его снова.",
      );
    default:
      return t(
        "The operation could not be completed. Your original files are unchanged.",
        "Не удалось завершить действие. Исходные файлы не изменены.",
      );
  }
}
export function LocalProjects(props: { t: Text; view: View }) {
  const epoch = useSyncExternalStore(listenSession, sessionEpoch, sessionEpoch);
  return <Workspace key={epoch} {...props} epoch={epoch} />;
}
function Workspace({ t, view, epoch }: { t: Text; view: View; epoch: number }) {
  const [saved, setSaved] = useState(restore),
    [name, setName] = useState(""),
    [id, setId] = useState(""),
    [filter, setFilter] = useState(""),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState<{
      id: string;
      name: string;
      line?: number;
    } | null>(null),
    [error, setError] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState(false);
  const active = useRef(true);
  const readLock = useRef(false);
  const initialView = view === "new";
  const [showCreate, setShowCreate] = useState(initialView);
  const rows = saved.rows;
  const project = rows.find((p) => p.id === id) ?? rows[0];
  const files = project ? (session.get(project.id) ?? []) : [];
  const preview =
    selected && rows.some((p) => p.id === selected.id)
      ? session.get(selected.id)?.find((f) => f.name === selected.name)
      : null;
  const { hits, truncated } = searchFiles(rows, session, filter, query);
  useEffect(() => {
    active.current = true;
    function update(e: StorageEvent) {
      if (e.key !== DIRECTORY_KEY && e.key !== null) return;
      const current = restore();
      setSaved(current);
      setSelected(null);
      if (current.available) {
        const ids = new Set(current.rows.map((p) => p.id));
        for (const key of session.keys())
          if (!ids.has(key)) session.delete(key);
      }
    }
    window.addEventListener("storage", update);
    return () => {
      active.current = false;
      window.removeEventListener("storage", update);
    };
  }, []);
  function reset() {
    setError("");
    setNote("");
    setConfirm(false);
  }
  function updateRows(next: Project[]) {
    write(next);
    setSaved({ rows: next, available: true });
  }
  function create() {
    reset();
    try {
      const newId = crypto.randomUUID();
      updateRows(createProject(directory(), name, newId));
      setId(newId);
      setSelected(null);
      setName("");
      setShowCreate(false);
      setNote(t("Project created.", "Проект создан."));
    } catch (e) {
      setError(explain(e, t));
    }
  }
  async function ingest(input: HTMLInputElement, backup: boolean) {
    const picks = Array.from(input.files ?? []);
    input.value = "";
    if (!picks.length || readLock.current) return;
    readLock.current = true;
    reset();
    setBusy(true);
    const stillHere = () => active.current && epoch === sessionEpoch();
    try {
      if (backup) {
        const first = picks[0];
        if (picks.length !== 1 || first.size > 2 * 1024 * 1024)
          throw Error("limit");
        let raw;
        try {
          raw = new TextDecoder("utf-8", { fatal: true }).decode(
            await first.arrayBuffer(),
          );
        } catch {
          throw Error("backup");
        }
        const bundle = openBundle(raw);
        if (!stillHere()) return;
        const current = directory();
        const match = current.find(
          (p) =>
            p.name.normalize("NFC").toLowerCase() ===
            bundle.name.normalize("NFC").toLowerCase(),
        );
        const key = match?.id ?? crypto.randomUUID();
        const next = match ? current : createProject(current, bundle.name, key);
        const staging = new Map(session);
        appendFiles(staging, key, bundle.files);
        if (!match) updateRows(next);
        else setSaved({ rows: current, available: true });
        session.set(key, staging.get(key)!);
        setId(key);
        setSelected(null);
        setShowCreate(false);
        setNote(t("Project backup opened.", "Копия проекта открыта."));
      } else {
        if (!project) throw Error("changed");
        if (
          picks.length + files.length > LIMIT.files ||
          picks.reduce((n, f) => n + f.size, 0) > LIMIT.total
        )
          throw Error("limit");
        const imported: Document[] = [];
        for (const file of picks) {
          if (!stillHere()) return;
          imported.push(await readDocument(file));
        }
        if (!stillHere()) return;
        const current = directory();
        if (!current.some((p) => p.id === project.id)) throw Error("changed");
        appendFiles(session, project.id, imported);
        setSaved({ rows: current, available: true });
        setNote(
          t("Files added for this session.", "Файлы добавлены в этот сеанс."),
        );
      }
    } catch (e) {
      if (stillHere()) setError(explain(e, t));
    } finally {
      readLock.current = false;
      if (stillHere()) setBusy(false);
    }
  }
  function removeProject() {
    reset();
    if (!project) return;
    try {
      const next = directory().filter((p) => p.id !== project.id);
      updateRows(next);
      session.delete(project.id);
      setId("");
      setSelected(null);
      setNote(t("Local project removed.", "Локальный проект удалён."));
    } catch (e) {
      setError(explain(e, t));
    }
  }
  function removeFile() {
    if (!selected) return;
    const entries = session.get(selected.id) ?? [];
    session.set(
      selected.id,
      entries.filter((f) => f.name !== selected.name),
    );
    setSelected(null);
    reset();
    setNote(t("File removed from this session.", "Файл удалён из сеанса."));
  }
  function exportProject() {
    if (!project) return;
    reset();
    try {
      const blob = new Blob([makeBundle(project, files)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "genyxo-project-" + project.id.slice(0, 8) + ".json";
      document.body.append(a);
      try {
        a.click();
      } finally {
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
      setNote(
        t(
          "Download requested. The backup is not encrypted.",
          "Запрошено скачивание. Резервная копия не зашифрована.",
        ),
      );
    } catch (e) {
      setError(explain(e, t));
    }
  }
  return (
    <section className="gx-local-projects" data-local-projects="">
      <p className="gx-project-intro">
        {t(
          "Local workspace. Project names stay on this device and are shared across Genyxo sign-ins. File contents stay only in this session, never in chat.",
          "Локальное пространство. Названия проектов доступны всем аккаунтам Genyxo в этом профиле устройства. Содержимое файлов остаётся только в сеансе и не попадает в чат.",
        )}
      </p>
      {!saved.available ? (
        <p role="alert">{explain(Error("directory"), t)}</p>
      ) : (
        <>
          {view === "find" ? (
            <>
              <label>
                {t("Search file contents", "Искать в содержимом файлов")}
                <input
                  data-initial
                  type="search"
                  maxLength={128}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.currentTarget.value);
                    setSelected(null);
                  }}
                />
              </label>
              <label>
                {t("Project", "Проект")}
                <select
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.currentTarget.value);
                    setSelected(null);
                  }}
                >
                  <option value="">{t("All projects", "Все проекты")}</option>
                  {rows.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {!rows.length ? (
                <p>
                  {t("No local projects yet.", "Локальных проектов пока нет.")}
                </p>
              ) : !rows.some(
                  (p) =>
                    (!filter || filter === p.id) &&
                    (session.get(p.id)?.length ?? 0) > 0,
                ) ? (
                <p>
                  {t(
                    "No files in this session.",
                    "В этом сеансе пока нет файлов.",
                  )}
                </p>
              ) : null}
              {query.trim() && (
                <>
                  <p role="status">
                    {hits.length
                      ? t("Matching lines: ", "Найдено строк: ") +
                        hits.length +
                        (truncated ? "+" : "")
                      : t("No matching lines.", "Совпадений нет.")}
                  </p>
                  <ul className="gx-project-list">
                    {hits.map((h) => (
                      <li key={h.project.id + ":" + h.name + ":" + h.line}>
                        <button
                          type="button"
                          onClick={() =>
                            setSelected({
                              id: h.project.id,
                              name: h.name,
                              line: h.line,
                            })
                          }
                        >
                          <strong>
                            {h.name}:{h.line}
                          </strong>
                          <small>
                            {h.project.name} · {h.snippet}
                          </small>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          ) : (
            <>
              <div className="gx-project-toolbar">
                <button
                  type="button"
                  aria-expanded={showCreate}
                  onClick={() => {
                    reset();
                    setShowCreate(!showCreate);
                  }}
                >
                  {t("New project", "Новый проект")}
                </button>
                <label className="gx-project-picker">
                  {t("Open project backup", "Открыть копию проекта")}
                  <input
                    type="file"
                    disabled={busy}
                    accept=".json"
                    onChange={(e) => void ingest(e.currentTarget, true)}
                  />
                </label>
              </div>
              {showCreate && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    create();
                  }}
                >
                  <label>
                    {t("Project name", "Название проекта")}
                    <input
                      data-initial
                      value={name}
                      maxLength={80}
                      onChange={(e) => setName(e.currentTarget.value)}
                      required
                    />
                  </label>
                  <button type="submit" disabled={!name.trim() || busy}>
                    {t("Create project", "Создать проект")}
                  </button>
                </form>
              )}
              {!rows.length ? (
                <p>
                  {t("No local projects yet.", "Локальных проектов пока нет.")}
                </p>
              ) : (
                project && (
                  <>
                    <label>
                      {t("Project", "Проект")}
                      <select
                        value={project.id}
                        disabled={busy}
                        onChange={(e) => {
                          reset();
                          setId(e.currentTarget.value);
                          setSelected(null);
                        }}
                      >
                        {rows.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="gx-project-picker">
                      {t("Add text files", "Добавить текстовые файлы")}
                      <input
                        type="file"
                        multiple
                        disabled={busy}
                        accept={ACCEPT}
                        onChange={(e) => void ingest(e.currentTarget, false)}
                      />
                    </label>
                    <small>
                      {t(
                        "UTF-8 · 64 KiB per file · 20 files per project · 512 KiB total",
                        "UTF-8 · до 64 КиБ на файл · 20 файлов на проект · 512 КиБ всего",
                      )}
                    </small>
                    {files.length ? (
                      <ul className="gx-project-list">
                        {files.map((f) => (
                          <li key={f.name}>
                            <button
                              type="button"
                              onClick={() =>
                                setSelected({ id: project.id, name: f.name })
                              }
                            >
                              {f.name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>
                        {t(
                          "No files in this session.",
                          "В этом сеансе пока нет файлов.",
                        )}
                      </p>
                    )}
                    <p className="gx-project-intro">
                      {t(
                        "To keep files after closing the app, export a backup. It contains a readable copy of the selected files.",
                        "Чтобы сохранить файлы после закрытия, экспортируйте проект. Копия содержит открытый текст выбранных файлов.",
                      )}
                    </p>
                    <div className="gx-project-toolbar">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={exportProject}
                      >
                        {t("Export project", "Экспортировать проект")}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirm(!confirm)}
                      >
                        {t("Remove project", "Удалить проект")}
                      </button>
                    </div>
                    {confirm && (
                      <div className="gx-project-alert">
                        <p>
                          {t(
                            "Remove this project name and its session copies? Original files are not changed.",
                            "Удалить название проекта и копии из сеанса? Исходные файлы останутся без изменений.",
                          )}
                        </p>
                        <button type="button" onClick={removeProject}>
                          {t("Confirm removal", "Подтвердить удаление")}
                        </button>{" "}
                        <button type="button" onClick={() => setConfirm(false)}>
                          {t("Cancel", "Отмена")}
                        </button>
                      </div>
                    )}
                  </>
                )
              )}
            </>
          )}
          {preview && selected && (
            <section
              aria-label={t("File preview", "Просмотр файла")}
              className="gx-project-preview"
            >
              <header>
                <strong>
                  {preview.name}
                  {selected.line ? ":" + selected.line : ""}
                </strong>
                <button type="button" onClick={() => setSelected(null)}>
                  {t("Close preview", "Закрыть просмотр")}
                </button>
              </header>
              <pre tabIndex={0}>
                {selected.line
                  ? preview.text.split(/\r\n|\r|\n/)[selected.line - 1]
                  : preview.text}
              </pre>
              {view !== "find" && (
                <button type="button" onClick={removeFile}>
                  {t("Remove from session", "Убрать из сеанса")}
                </button>
              )}
            </section>
          )}
          {busy && (
            <p role="status">
              {t("Reading selected files…", "Чтение выбранных файлов…")}
            </p>
          )}
          {note && <p role="status">{note}</p>}
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </section>
  );
}
