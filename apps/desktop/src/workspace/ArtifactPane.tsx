import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { api } from "./api";
import { artifacts, useWorkspace } from "./app-context";
import { useArtifactKinds } from "./artifact-kinds";
import {
  artifactFormats,
  isDrawn,
  type ArtifactFormat,
  type ArtifactVersion,
} from "./artifact-types";
import { ChartEditor } from "./ChartEditor";
import { DocEditor, type DocHandle } from "./DocEditor";
import { downloadArtifact } from "./download-item";
import { saveFile } from "./save-file";
import { drawnScenes, scenePng } from "./scene-view";
import { usePreferences } from "./preferences-context";
import { signal } from "./signals";
import {
  Button,
  Empty,
  Icon,
  IconButton,
  Loading,
  Menu,
  Popover,
  Spinner,
  useFeedback,
} from "./ui";
import { useRemote } from "./use-remote";

const SlidesEditor = lazy(() =>
  import("./SlidesEditor").then((module) => ({ default: module.SlidesEditor })),
);
const SheetEditor = lazy(() =>
  import("./SheetEditor").then((module) => ({ default: module.SheetEditor })),
);
const BoardEditor = lazy(() =>
  import("./CanvasEditor").then((module) => ({ default: module.BoardEditor })),
);
const DesignEditor = lazy(() =>
  import("./CanvasEditor").then((module) => ({ default: module.DesignEditor })),
);
const editors = {
  doc: DocEditor,
  slides: SlidesEditor,
  sheet: SheetEditor,
  chart: ChartEditor,
  board: BoardEditor,
  design: DesignEditor,
} as const;

type Preview = Readonly<{
  version: ArtifactVersion;
  title: string;
  content: string;
}>;

function Versions({
  id,
  onPick,
}: {
  id: string;
  onPick: (version: ArtifactVersion) => void;
}) {
  const { t, explain, locale } = usePreferences();
  const load = useCallback(async () => {
    await artifacts.flushAll();
    return api.artifactVersions(id);
  }, [id]);
  const { data, error } = useRemote(load);
  if (error !== null) return <p className="gx-block-text">{explain(error)}</p>;
  if (!data) return <Loading rows={4} shape="nav" />;
  return data.map((version, index) => (
    <button
      key={version.revision}
      type="button"
      data-item
      role="menuitem"
      className="gx-item"
      onClick={() => onPick(version)}
    >
      <Icon name={version.author === "agent" ? "spark" : "person"} />
      <span className="gx-item-label">
        {index === 0
          ? t("Current version", "Текущая версия")
          : new Date(version.createdAt).toLocaleString(locale, {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
        <small>
          {version.author === "agent"
            ? t("Changed by Genyxo", "Изменил Genyxo")
            : t("Changed by you", "Изменили вы")}
        </small>
      </span>
    </button>
  ));
}

export function ArtifactPane({
  fileKey,
  chatKey,
  shown,
  onEnd,
}: {
  fileKey: string;
  chatKey: string | null;
  shown: boolean;
  onEnd: () => void;
}) {
  const { t, explain, locale } = usePreferences();
  const { notify, report, confirm } = useFeedback();
  const { chats, newChat, view } = useWorkspace();
  const kinds = useArtifactKinds();
  const file = useSyncExternalStore(artifacts.subscribe, () =>
    artifacts.get(fileKey),
  );
  const linked = useSyncExternalStore(artifacts.subscribe, () =>
    chatKey ? artifacts.linked(chatKey)?.key : undefined,
  );
  const editor = useRef<DocHandle>(null);
  const [steps, setSteps] = useState({ undo: false, redo: false });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const writing = file?.state === "writing";
  if (writing && preview) setPreview(null);

  useEffect(
    () => artifacts.watch(fileKey, () => editor.current?.pull()),
    [fileKey],
  );
  useEffect(() => {
    const save = () => void artifacts.flush(fileKey);
    window.addEventListener("blur", save);
    return () => window.removeEventListener("blur", save);
  }, [fileKey]);

  if (!file) return null;
  if (file.state === "loading" && !file.content)
    return (
      <div className="gx-panel gx-artifact">
        <Loading rows={9} shape="document" />
      </div>
    );
  if (file.state === "failed")
    return (
      <Empty
        title={t("The file did not open", "Файл не открылся")}
        text={explain({ code: file.problem })}
        action={
          <Button onClick={() => void artifacts.reload(fileKey)}>
            {t("Try again", "Повторить")}
          </Button>
        }
      />
    );

  const look = kinds[file.kind];
  const Editor = editors[file.kind];
  const formats: Readonly<Record<ArtifactFormat, string>> = {
    pdf: "PDF",
    docx: "Word",
    md: "Markdown",
    pptx: "PowerPoint",
    xlsx: "Excel",
    csv: "CSV",
    svg: "SVG",
  };
  const save = async (format: ArtifactFormat) => {
    setBusy(true);
    try {
      await artifacts.flush(fileKey);
      const id = artifacts.get(fileKey)?.id;
      if (!id) {
        notify(t("The file is still empty.", "Файл пока пустой."), {
          tone: "error",
        });
        return;
      }
      const name = await downloadArtifact(id, format);
      notify(t(`Downloaded: ${name}`, `Скачано: ${name}`));
    } catch (error) {
      report(error, () => void save(format));
    } finally {
      setBusy(false);
    }
  };
  const picture = async () => {
    if (!isDrawn(file.kind)) return;
    editor.current?.pull();
    setBusy(true);
    try {
      const { content, title } = artifacts.get(fileKey) ?? file;
      const scenes = drawnScenes(file.kind, content, t("Other", "Другое"));
      if (!scenes.length) {
        notify(t("The file is still empty.", "Файл пока пустой."), {
          tone: "error",
        });
        return;
      }
      const start = title.replace(/[\\/:*?"<>|\s]+/g, " ").trim() || look.name;
      for (const [at, scene] of scenes.entries()) {
        const name = `${start}${scenes.length > 1 ? ` ${at + 1}` : ""}.png`;
        saveFile(await scenePng(scene), name);
        notify(t(`Downloaded: ${name}`, `Скачано: ${name}`));
      }
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  };
  const pick = async (version: ArtifactVersion) => {
    if (!file.id) return;
    if (version.revision === file.revision) return setPreview(null);
    try {
      const found = await api.artifactVersion(file.id, version.revision);
      setPreview({ version, ...found });
    } catch (error) {
      report(error);
    }
  };
  const ask = () => {
    if (view.page === "chat" && chatKey && chats.get(chatKey))
      artifacts.link(chatKey, fileKey);
    else {
      newChat();
      artifacts.link(chats.create(null), fileKey);
    }
    setTimeout(() => signal("focus"), 60);
  };
  const state = writing
    ? t("Genyxo is writing…", "Genyxo пишет…")
    : file.saving === "saved"
      ? file.id
        ? t("Saved", "Сохранено")
        : ""
      : file.saving === "failed"
        ? t("Not saved", "Не сохранено")
        : t("Saving…", "Сохраняю…");

  return (
    <div className="gx-panel gx-artifact" data-writing={writing || undefined}>
      <header>
        <span className="gx-file-badge" data-tint={look.tint}>
          <Icon name={look.icon} />
        </span>
        <input
          className="gx-artifact-title"
          value={file.title}
          maxLength={200}
          disabled={writing || preview !== null}
          placeholder={t("Untitled", "Без названия")}
          aria-label={t("File name", "Название файла")}
          onChange={(event) =>
            artifacts.edit(fileKey, { title: event.target.value })
          }
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
        <span
          className="gx-artifact-state"
          role="status"
          data-state={file.saving}
        >
          {writing && <Spinner />}
          {file.saving === "failed" && !writing ? (
            <button
              type="button"
              title={
                file.problem === "outdated"
                  ? explain({ code: file.problem })
                  : t("Save again", "Сохранить ещё раз")
              }
              onClick={() => void artifacts.flush(fileKey)}
            >
              {state}
            </button>
          ) : (
            state
          )}
        </span>
        <span className="gx-grow" />
        <IconButton
          icon="undo"
          label={t("Undo (Ctrl+Z)", "Отменить (Ctrl+Z)")}
          disabled={!steps.undo || writing || preview !== null}
          onClick={() => editor.current?.undo()}
        />
        <IconButton
          icon="redo"
          label={t("Redo (Ctrl+Y)", "Повторить (Ctrl+Y)")}
          disabled={!steps.redo || writing || preview !== null}
          onClick={() => editor.current?.redo()}
        />
        <Popover
          className="gx-icon-button"
          popupClassName="gx-versions"
          label={t("Versions", "Версии")}
          disabled={!file.id || writing}
          trigger={<Icon name="clock" />}
        >
          {(close) =>
            file.id && (
              <Versions
                id={file.id}
                onPick={(version) => {
                  close();
                  void pick(version);
                }}
              />
            )
          }
        </Popover>
        <Menu
          className="gx-button is-primary gx-artifact-save"
          disabled={writing || busy}
          trigger={
            <>
              {busy ? <Spinner /> : <Icon name="download" />}
              <span>{t("Download", "Скачать")}</span>
            </>
          }
          label={t("Download", "Скачать")}
          items={[
            ...(isDrawn(file.kind)
              ? [
                  {
                    label: "PNG",
                    icon: "image" as const,
                    onSelect: () => void picture(),
                  },
                ]
              : []),
            ...artifactFormats[file.kind].map((format) => ({
              label: formats[format],
              icon: "file" as const,
              onSelect: () => void save(format),
            })),
          ]}
        />
        <Menu
          className="gx-icon-button"
          label={t("File actions", "Действия с файлом")}
          trigger={<Icon name="more" />}
          items={[
            {
              label: t("Ask Genyxo about the file", "Спросить Genyxo о файле"),
              icon: "chat",
              disabled: linked === fileKey,
              onSelect: ask,
            },
            {
              label: t("Copy text", "Копировать текст"),
              icon: "copy",
              disabled: !file.content,
              onSelect: () =>
                void navigator.clipboard.writeText(file.content).then(
                  () => notify(t("Copied", "Скопировано")),
                  (error: unknown) => report(error),
                ),
            },
            "-",
            {
              label: t("Delete file", "Удалить файл"),
              icon: "trash",
              danger: true,
              disabled: writing,
              onSelect: () =>
                confirm({
                  title: t("Delete file?", "Удалить файл?"),
                  text: t(
                    "The file and all its versions will be deleted permanently.",
                    "Файл и все его версии удалятся без возможности восстановления.",
                  ),
                  action: t("Delete", "Удалить"),
                  onConfirm: () =>
                    void (async () => {
                      try {
                        await artifacts.erase(fileKey);
                        onEnd();
                      } catch (error) {
                        report(error);
                      }
                    })(),
                }),
            },
          ]}
        />
      </header>
      {preview && (
        <div className="gx-artifact-old" role="status">
          <span>
            {t("Version from", "Версия от")}{" "}
            {new Date(preview.version.createdAt).toLocaleString(locale, {
              day: "numeric",
              month: "long",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
          <Button tone="plain" onClick={() => setPreview(null)}>
            {t("Back to the current one", "К текущей")}
          </Button>
          {preview.content !== file.content && (
            <Button
              tone="primary"
              onClick={() => {
                const { title, content } = preview;
                setPreview(null);
                artifacts.edit(fileKey, { title, content }, true);
              }}
            >
              {t("Restore", "Восстановить")}
            </Button>
          )}
        </div>
      )}
      <Suspense fallback={<Loading rows={6} shape="nav" />}>
        <Editor
          key={preview ? `v${preview.version.revision}` : "now"}
          ref={editor}
          content={preview?.content ?? file.content}
          epoch={file.epoch}
          editable={file.state === "ready" && !preview && shown}
          live={writing}
          label={file.title || look.name}
          onChange={(content) => !preview && artifacts.edit(fileKey, { content })}
          onHistory={(undo, redo) => setSteps({ undo, redo })}
        />
      </Suspense>
    </div>
  );
}
