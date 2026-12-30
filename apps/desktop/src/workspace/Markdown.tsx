import { openLink } from "./links";
import {
  createContext,
  memo,
  useContext,
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { api } from "./api";
import { useArtifactKinds } from "./artifact-kinds";
import { readCard, type ArtifactCard } from "./artifact-types";
import { CodeBlock } from "./CodeView";
import { languageId } from "./code-info";
import { DataTable } from "./DataTable";
import { Diagram } from "./Diagram";
import { Formula, InlineFormula } from "./Formula";
import {
  parseInline,
  parseMarkdown,
  plainText,
  safeLink,
  settle,
  splitBlocks,
  type Block,
  type Callout,
  type Inline,
} from "./markdown-parser";
import { pluginActionId } from "./plugin-action";
import { PluginActionCard } from "./PluginActionCard";
import { OfferedPlan } from "./PlanOffer";
import { usePreferences } from "./preferences-context";
import { signal } from "./signals";
import { readCsv } from "./table-data";
import { Icon, type IconName } from "./ui";
import { isRow, rows, text } from "./values";

const images = new Map<string, Promise<string>>();
export function loadImage(url: string) {
  let image = images.get(url);
  if (!image) {
    image = api.image(url);
    images.set(url, image);
    image.catch(() => images.delete(url));
    if (images.size > 60) images.delete([...images.keys()][0]);
  }
  return image;
}

export function RemoteImage({ url, alt }: { url: string; alt: string }) {
  const { t } = usePreferences();
  const [image, setImage] = useState<{ url: string; data: string | null }>();
  useEffect(() => {
    let current = true;
    loadImage(url).then(
      (data) => current && setImage({ url, data }),
      () => current && setImage({ url, data: null }),
    );
    return () => {
      current = false;
    };
  }, [url]);
  if (image?.url !== url) return <span className="gx-image is-loading" />;
  return image.data ? (
    <img className="gx-image" src={image.data} alt={alt} />
  ) : (
    <button
      type="button"
      className="gx-image is-missing"
      onClick={() => void api.openLink(url).catch(() => {})}
    >
      <Icon name="image" />
      {t("Open image in the browser", "Открыть изображение в браузере")}
    </button>
  );
}

export function openExternal(url: string) {
  const safe = safeLink(url);
  if (safe) openLink(safe);
}

type Notes = ReadonlyMap<string, Readonly<{ number: number; text: string }>>;
const NotesContext = createContext<Notes>(new Map());

const jump = (event: MouseEvent<HTMLElement>, selector: string) => {
  const target = event.currentTarget
    .closest(".gx-prose.is-root")
    ?.querySelector<HTMLElement>(selector);
  target?.scrollIntoView({ block: "center", behavior: "smooth" });
  target?.focus({ preventScroll: true });
};

function NoteLink({ id }: { id: string }) {
  const { t } = usePreferences();
  const note = useContext(NotesContext).get(id);
  if (!note) return null;
  return (
    <sup>
      <button
        type="button"
        className="gx-note-link"
        data-note-link={note.number}
        aria-label={`${t("Footnote", "Сноска")} ${note.number}`}
        title={note.text}
        onClick={(event) => jump(event, `[data-note="${note.number}"]`)}
      >
        {note.number}
      </button>
    </sup>
  );
}

function SmartLink({
  href,
  nodes,
}: {
  href: string;
  nodes: readonly Inline[];
}) {
  const label = plainText(nodes);
  if (/^\d{1,3}$/.test(label))
    return (
      <Link href={href} className="gx-cite">
        {hostOf(href)}
      </Link>
    );
  return (
    <Link href={href}>
      {label === href ? (
        href.replace(/^https:\/\/(?:www\.)?|\/$/g, "")
      ) : (
        <Inlines nodes={nodes} />
      )}
    </Link>
  );
}

function Link({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      className={className}
      href={href}
      title={href}
      onClick={(event) => {
        event.preventDefault();
        openExternal(href);
      }}
      onAuxClick={(event) => event.preventDefault()}
    >
      {children}
    </a>
  );
}

function Inlines({ nodes }: { nodes: readonly Inline[] }): ReactNode {
  return nodes.map((node, index) => {
    switch (node.kind) {
      case "text":
        return node.text;
      case "code":
        return <code key={index}>{node.text}</code>;
      case "math":
        return node.display ? (
          <Formula key={index} tex={node.tex} />
        ) : (
          <InlineFormula key={index} tex={node.tex} />
        );
      case "note":
        return <NoteLink key={index} id={node.id} />;
      case "link":
        return <SmartLink key={index} href={node.href} nodes={node.children} />;
      case "image":
        return <RemoteImage key={index} url={node.href} alt={node.alt} />;
      case "break":
        return <br key={index} />;
      default: {
        const Tag = node.kind === "strike" ? "s" : node.kind;
        return (
          <Tag key={index}>
            <Inlines nodes={node.children} />
          </Tag>
        );
      }
    }
  });
}

const toneIcons: Readonly<Record<Callout, IconName>> = {
  note: "info",
  tip: "bulb",
  important: "star",
  warning: "warning",
  caution: "danger",
};

function CalloutBlock({
  tone,
  title,
  children,
}: {
  tone: Callout;
  title: readonly Inline[];
  children: ReactNode;
}) {
  const { t } = usePreferences();
  const names: Readonly<Record<Callout, string>> = {
    note: t("Note", "Заметка"),
    tip: t("Tip", "Совет"),
    important: t("Important", "Важно"),
    warning: t("Warning", "Внимание"),
    caution: t("Caution", "Опасно"),
  };
  return (
    <aside className="gx-callout" data-tone={tone}>
      <p className="gx-callout-title">
        <Icon name={toneIcons[tone]} />
        <span>{title.length ? <Inlines nodes={title} /> : names[tone]}</span>
      </p>
      {children}
    </aside>
  );
}

function Csv({ source, language }: { source: string; language: string }) {
  const rows = useMemo(
    () => readCsv(source, language === "tsv" ? "\t" : undefined),
    [language, source],
  );
  const cells = useMemo(
    () =>
      rows?.map((row) =>
        row.map((cell): readonly Inline[] => [{ kind: "text", text: cell }]),
      ),
    [rows],
  );
  return cells ? (
    <DataTable
      head={cells[0]}
      rows={cells.slice(1)}
      render={(cell) => plainText(cell)}
    />
  ) : (
    <CodeBlock source={source} language="text" />
  );
}

const renderCell = (cell: readonly Inline[]) => <Inlines nodes={cell} />;

function parse(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    return null;
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

function Sources({
  items,
}: {
  items: readonly Readonly<{ url: string; title: string }>[];
}) {
  const { t } = usePreferences();
  return (
    <details className="gx-details">
      <summary>
        {t("Sources", "Источники")}
        <span>{items.length}</span>
        <Icon name="down" />
      </summary>
      <ol className="gx-sources">
        {items.map((item) => (
          <li key={item.url}>
            <Link href={item.url}>
              <span>{item.title || hostOf(item.url)}</span>
              <small>{hostOf(item.url)}</small>
            </Link>
          </li>
        ))}
      </ol>
    </details>
  );
}

function ArtifactLink({ card }: { card: ArtifactCard }) {
  const { t } = usePreferences();
  const kinds = useArtifactKinds();
  const { icon, tint, name } = kinds[card.kind];
  return (
    <button
      type="button"
      className="gx-file-card"
      onClick={() => signal("artifact-open", JSON.stringify(card))}
    >
      <span className="gx-file-badge" data-tint={tint}>
        <Icon name={icon} />
      </span>
      <span className="gx-file-name">
        <strong>{card.title || t("Untitled", "Без названия")}</strong>
        <small>
          {card.whole
            ? name
            : t(`${name}, not finished`, `${name}, не дописан`)}
        </small>
      </span>
      <span className="gx-file-open">{t("Open", "Открыть")}</span>
    </button>
  );
}

function Card({ kind, source }: { kind: string; source: string }) {
  const { t } = usePreferences();
  const value = parse(source);
  if (kind === "genyxo-next" || !isRow(value)) return null;
  if (kind === "genyxo-sources") {
    const items = rows(value.sources, (row) => {
      const url = safeLink(text(row.url));
      return url ? { url, title: text(row.title) } : null;
    });
    return items.length ? <Sources items={items} /> : null;
  }
  if (kind === "genyxo-code" && text(value.code))
    return (
      <>
        <CodeBlock
          source={text(value.code)}
          language={text(value.language, "python")}
        />
        {text(value.output) && (
          <CodeBlock source={text(value.output)} language="text" />
        )}
      </>
    );
  if (kind === "genyxo-file") {
    const card = readCard(value);
    return card ? <ArtifactLink card={card} /> : null;
  }
  const asked = kind === "genyxo-action" ? pluginActionId(value) : null;
  if (asked)
    return (
      <PluginActionCard
        id={asked}
        plugin={text(value.plugin)}
        name={text(value.pluginName, "Genyxo")}
      />
    );
  const known: Readonly<Record<string, readonly [IconName, string]>> = {
    "genyxo-memory": [
      "check",
      value.action === "forgotten"
        ? t("Removed from memory", "Удалено из памяти")
        : t("Saved to memory", "Сохранено в памяти"),
    ],
    "genyxo-task": ["clock", t("Scheduled task", "Задача по расписанию")],
    "genyxo-media": ["image", t("Media", "Медиа")],
    "genyxo-weather": ["globe", t("Weather", "Погода")],
    "genyxo-market": ["info", t("Market data", "Рыночные данные")],
    "genyxo-time": ["clock", t("Time", "Время")],
    "genyxo-map": ["globe", t("Map", "Карта")],
    "genyxo-action": ["code", t("Code action", "Действие в коде")],
  };
  const [icon, label] = known[kind] ?? ["info", t("Card", "Карточка")];
  const place = isRow(value.place) ? text(value.place.name) : text(value.place);
  const temperature =
    typeof value.temperature === "number"
      ? ` · ${Math.round(value.temperature)}°`
      : "";
  const detail =
    (text(value.title) ||
      text(value.fact) ||
      text(value.name) ||
      text(value.path) ||
      place) + temperature;
  return (
    <div className="gx-card-line">
      <Icon name={icon} />
      <span>{label}</span>
      {detail && <strong>{detail}</strong>}
    </div>
  );
}

function Fence({
  block,
  live,
}: {
  block: Extract<Block, { kind: "code" }>;
  live: boolean;
}) {
  const writing = live && !block.closed;
  const id = languageId(block.language);
  if (block.language === "genyxo-plan")
    return <OfferedPlan source={block.text} />;
  if (block.language.startsWith("genyxo-"))
    return block.closed ? (
      <Card kind={block.language} source={block.text} />
    ) : null;
  if (id === "mermaid") return <Diagram source={block.text} live={writing} />;
  if (!writing && (id === "csv" || id === "tsv"))
    return <Csv source={block.text} language={id} />;
  if (id === "math") return <Formula tex={block.text} live={writing} />;
  return (
    <CodeBlock
      source={block.text}
      language={block.language}
      name={block.name}
      live={writing}
    />
  );
}

function Blocks({
  blocks,
  live = false,
}: {
  blocks: readonly Block[];
  live?: boolean;
}): ReactNode {
  return blocks.map((block, index) => {
    switch (block.kind) {
      case "paragraph":
        return (
          <p key={index}>
            <Inlines nodes={block.children} />
          </p>
        );
      case "heading": {
        const Tag = (["h3", "h3", "h4", "h5", "h6", "h6"] as const)[
          block.level - 1
        ];
        return (
          <Tag key={index} data-level={block.level}>
            <Inlines nodes={block.children} />
          </Tag>
        );
      }
      case "code":
        return <Fence key={index} block={block} live={live} />;
      case "math":
        return (
          <Formula key={index} tex={block.tex} live={live && !block.closed} />
        );
      case "callout":
        return (
          <CalloutBlock key={index} tone={block.tone} title={block.title}>
            <Blocks blocks={block.blocks} live={live} />
          </CalloutBlock>
        );
      case "details":
        return (
          <details key={index} className="gx-spoiler" open={block.open}>
            <summary>
              <Icon name="right" />
              <span>
                <Inlines nodes={block.summary} />
              </span>
            </summary>
            <div>
              <Blocks blocks={block.blocks} live={live} />
            </div>
          </details>
        );
      case "note":
        return null;
      case "quote":
        return (
          <blockquote key={index}>
            <Blocks blocks={block.blocks} live={live} />
          </blockquote>
        );
      case "list": {
        const items = block.items.map((item, position) => (
          <li
            key={position}
            className={item.checked === null ? undefined : "is-task"}
          >
            {item.checked !== null && (
              <span className="gx-task-mark" data-checked={item.checked}>
                {item.checked && <Icon name="check" />}
              </span>
            )}
            {item.blocks.length === 1 && item.blocks[0].kind === "paragraph" ? (
              <Inlines nodes={item.blocks[0].children} />
            ) : (
              <div>
                <Blocks blocks={item.blocks} live={live} />
              </div>
            )}
          </li>
        ));
        return block.ordered ? (
          <ol key={index} start={block.start}>
            {items}
          </ol>
        ) : (
          <ul key={index}>{items}</ul>
        );
      }
      case "table":
        return (
          <DataTable
            key={index}
            head={block.head}
            rows={block.rows}
            align={block.align}
            live={live}
            render={renderCell}
          />
        );
      case "rule":
        return <hr key={index} />;
    }
  });
}

const Part = memo(function Part({
  source,
  live,
}: {
  source: string;
  live: boolean;
}) {
  const blocks = useMemo(
    () => parseMarkdown(live ? settle(source) : source),
    [live, source],
  );
  return <Blocks blocks={blocks} live={live} />;
});

const noteStart = /^ {0,3}\[\^([^\]\s]+)\]:/;

function numberNotes(parts: readonly string[]): Notes {
  const texts = new Map(
    parts.flatMap((part) => {
      const [note] = noteStart.test(part) ? parseMarkdown(part) : [];
      return note?.kind === "note"
        ? [[note.id, part.replace(noteStart, "").trim()] as const]
        : [];
    }),
  );
  const notes = new Map<string, { number: number; text: string }>();
  if (!texts.size) return notes;
  for (const part of parts)
    if (!noteStart.test(part))
      for (const [, id] of part.matchAll(/\[\^([^\]\s]+)\]/g)) {
        const text = texts.get(id);
        if (text !== undefined && !notes.has(id))
          notes.set(id, { number: notes.size + 1, text });
      }
  return notes;
}

function NoteList({ notes }: { notes: Notes }) {
  const { t } = usePreferences();
  return (
    <ol className="gx-notes" aria-label={t("Footnotes", "Сноски")}>
      {[...notes.values()].map(({ number, text: note }) => (
        <li key={number} data-note={number} tabIndex={-1}>
          <Inlines nodes={parseInline(note)} />
          <button
            type="button"
            className="gx-note-back"
            aria-label={t("Back to the text", "Вернуться к тексту")}
            onClick={(event) => jump(event, `[data-note-link="${number}"]`)}
          >
            <Icon name="undo" />
          </button>
        </li>
      ))}
    </ol>
  );
}

export const Markdown = memo(function Markdown({
  source,
  live = false,
}: {
  source: string;
  live?: boolean;
}) {
  const parts = useMemo(() => splitBlocks(source), [source]);
  const next = numberNotes(parts);
  const signature = JSON.stringify([...next]);
  const notes = useMemo<Notes>(
    () =>
      new Map(
        JSON.parse(signature) as [string, { number: number; text: string }][],
      ),
    [signature],
  );
  return (
    <NotesContext value={notes}>
      <div className="gx-prose is-root">
        {parts.map((part, index) => (
          <Part
            key={index}
            source={part}
            live={live && index === parts.length - 1}
          />
        ))}
        {notes.size > 0 && <NoteList notes={notes} />}
      </div>
    </NotesContext>
  );
});
