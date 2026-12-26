import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { api, type TurnFile } from "./api";
import { textFile } from "./attachments";
import { includesText } from "./catalog-filters";
import type { Plugin, Skill } from "./contracts";
import { useWorkspace } from "./app-context";
import { PluginLogo } from "./PluginLogo";
import { usePreferences } from "./preferences-context";
import type { Trigger } from "./trigger";
import { Icon, useFeedback, type IconName } from "./ui";

export type QuickAction = Readonly<{
  id: string;
  icon: IconName;
  label: string;
  hint?: string;
  checked?: boolean;
  onSelect: () => void;
}>;
export type MenuHandle = Readonly<{
  press: (event: KeyboardEvent<HTMLElement>) => boolean;
}>;
type Row = Readonly<{
  id: string;
  glyph: ReactNode;
  label: string;
  hint?: string;
  checked?: boolean;
  run: () => void;
}>;
type Section = Readonly<{ title: string; rows: readonly Row[] }>;

let catalog: Promise<
  Readonly<{ plugins: readonly Plugin[]; skills: readonly Skill[] }>
> | null = null;
const loadCatalog = () =>
  (catalog ??= Promise.all([
    api.plugins().then(
      (value) => value.items.filter((plugin) => plugin.connected),
      () => [],
    ),
    api.skills().then(
      (page) => page.items,
      () => [],
    ),
  ]).then(([plugins, skills]) => ({ plugins, skills })));

const transcript = (
  title: string,
  items: readonly Readonly<{ role: string; text: string }>[],
) =>
  textFile(
    `${title.replace(/[\\/:*?"<>|]/g, " ").slice(0, 80)}.txt`,
    items.map((item) => `${item.role}:\n${item.text}`).join("\n\n"),
  );

export function ComposerMenu({
  ref,
  trigger,
  actions,
  loadFiles,
  freshChat,
  onQuery,
  onInsert,
  onAttach,
  onSkill,
  onClose,
}: {
  ref: Ref<MenuHandle>;
  trigger: Trigger;
  actions: readonly QuickAction[];
  loadFiles?: () => Promise<readonly string[]>;
  freshChat: boolean;
  onQuery: (query: string) => void;
  onInsert: (text: string) => void;
  onAttach: (file: TurnFile) => void;
  onSkill: (skill: Readonly<{ id: number; name: string }>) => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const { conversations } = useWorkspace();
  const { report } = useFeedback();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [plugins, setPlugins] = useState<readonly Plugin[]>([]);
  const [skills, setSkills] = useState<readonly Skill[]>([]);
  const [files, setFiles] = useState<readonly string[] | null>(null);
  const [active, setActive] = useState(0);
  const { kind, query } = trigger;
  const filesLoader = useRef(loadFiles);

  useEffect(() => {
    let current = true;
    catalog = null;
    void loadCatalog().then((found) => {
      if (!current) return;
      setPlugins(found.plugins);
      setSkills(found.skills);
    });
    filesLoader.current?.().then(
      (found) => current && setFiles(found),
      () => current && setFiles([]),
    );
    if (kind === "+") search.current?.focus({ preventScroll: true });
    return () => {
      current = false;
    };
  }, [kind]);
  useEffect(() => setActive(0), [query, kind]);
  useEffect(() => {
    const away = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        !event.target.closest("[data-composer-menu]")
      )
        onClose();
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [onClose]);

  const sections = useMemo<readonly Section[]>(() => {
    const matches = (...values: string[]) => includesText(query, ...values);
    const found: Section[] = [];
    const add = (title: string, rows: readonly Row[]) => {
      if (rows.length) found.push({ title, rows });
    };
    if (kind !== "@")
      add(
        t("Add", "Добавить"),
        actions
          .filter((item) => matches(item.label, item.hint ?? ""))
          .map((item) => ({
            id: item.id,
            glyph: <Icon name={item.icon} />,
            label: item.label,
            hint: item.hint,
            checked: item.checked,
            run: item.onSelect,
          })),
      );
    const named = [...(files ?? [])]
      .filter((path) => query !== "" && matches(path))
      .sort(
        (left, right) =>
          Number(!includesText(query, left.split("/").at(-1) ?? "")) -
            Number(!includesText(query, right.split("/").at(-1) ?? "")) ||
          left.length - right.length,
      );
    const suggested = query === "" && kind === "@" ? (files ?? []) : named;
    if (kind !== "/")
      add(
        t("Project files", "Файлы проекта"),
        suggested.slice(0, 8).map((path) => ({
          id: `file-${path}`,
          glyph: <Icon name="file" />,
          label: path.split("/").at(-1) ?? path,
          hint: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "",
          run: () => onInsert(`@${path}`),
        })),
      );
    if (kind !== "/")
      add(
        t("Plugins", "Плагины"),
        plugins
          .filter((plugin) => matches(plugin.name, plugin.description))
          .slice(0, query ? 12 : 8)
          .map((plugin) => ({
            id: `plugin-${plugin.id}`,
            glyph: <PluginLogo id={plugin.id} />,
            label: plugin.name,
            hint: plugin.description,
            run: () => onInsert(`@${plugin.name}`),
          })),
      );
    if (kind !== "@")
      add(
        t("Skills", "Навыки"),
        skills
          .filter((skill) => matches(skill.name, skill.description))
          .slice(0, query ? 12 : 6)
          .map((skill) => ({
            id: `skill-${skill.id}`,
            glyph: <Icon name="spark" />,
            label: skill.name,
            hint: skill.description,
            run: () =>
              freshChat
                ? onSkill({ id: skill.id, name: skill.name })
                : onAttach(textFile(`${skill.name}.txt`, skill.instructions)),
          })),
      );
    if (kind !== "/")
      add(
        t("Chats", "Чаты"),
        (conversations ?? [])
          .filter((chat) => chat.title && query !== "" && matches(chat.title))
          .slice(0, 6)
          .map((chat) => ({
            id: `chat-${chat.id}`,
            glyph: <Icon name="chat" />,
            label: chat.title,
            hint: t("Attach the conversation", "Приложить переписку"),
            run: () =>
              void api.messages(chat.id).then(
                (page) =>
                  onAttach(
                    transcript(
                      chat.title,
                      page.items.map((item) => ({
                        role: item.role,
                        text: item.content,
                      })),
                    ),
                  ),
                (error: unknown) => report(error),
              ),
          })),
      );
    return found;
  }, [actions, conversations, files, freshChat, kind, onAttach, onInsert, onSkill, plugins, query, report, skills, t]);

  const rows = sections.flatMap((section) => section.rows);
  const at = Math.min(active, rows.length - 1);
  useEffect(() => {
    root.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [at]);

  useLayoutEffect(() => {
    const top = box.current?.parentElement?.getBoundingClientRect().top;
    if (box.current && top !== undefined)
      box.current.style.maxHeight = `${Math.max(140, Math.min(368, top - 16))}px`;
  });

  const choose = (row: Row) => {
    onClose();
    row.run();
  };
  const press: MenuHandle["press"] = (event) => {
    if (event.nativeEvent.isComposing) return false;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return true;
    }
    if (!rows.length) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive(
        (at + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length,
      );
      return true;
    }
    if (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey)) {
      event.preventDefault();
      choose(rows[at]);
      return true;
    }
    return false;
  };
  useImperativeHandle(ref, () => ({ press }));

  if (kind !== "+" && !rows.length) return null;
  return (
    <div ref={box} className="gx-quick" data-composer-menu data-from={kind}>
      {kind === "+" && (
        <input
          ref={search}
          className="gx-popover-search"
          value={query}
          placeholder={t(
            "Find an action, file, plugin or chat",
            "Найти действие, файл, плагин или чат",
          )}
          aria-label={t("Search the menu", "Поиск по меню")}
          role="combobox"
          aria-expanded="true"
          aria-controls={id}
          aria-activedescendant={rows[at] && `${id}-${at}`}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={press}
        />
      )}
      <div
        ref={root}
        id={id}
        role="listbox"
        aria-label={t("Add to the message", "Добавить к сообщению")}
      >
        {sections.map((section) => (
          <div key={section.title} role="group" aria-label={section.title}>
            <p aria-hidden="true">{section.title}</p>
            {section.rows.map((row) => {
              const index = rows.indexOf(row);
              return (
                <button
                  key={row.id}
                  id={`${id}-${index}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  className="gx-item"
                  aria-selected={index === at}
                  onPointerMove={() => index !== at && setActive(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(row)}
                >
                  <span className="gx-quick-glyph">{row.glyph}</span>
                  <span className="gx-quick-label">
                    {row.label}
                    {row.hint && <small>{row.hint}</small>}
                  </span>
                  {row.checked && <Icon name="check" />}
                </button>
              );
            })}
          </div>
        ))}
        {!rows.length && (
          <p className="gx-popover-empty">
            {t("Nothing found", "Ничего не найдено")}
          </p>
        )}
      </div>
    </div>
  );
}
