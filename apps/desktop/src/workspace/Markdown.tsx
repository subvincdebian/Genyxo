import { memo, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./api";
import { highlight } from "./highlight";
import {
  parseMarkdown,
  safeLink,
  splitBlocks,
  type Block,
  type Inline,
} from "./markdown-parser";
import { usePreferences } from "./preferences-context";
import { CopyButton, Icon, type IconName } from "./ui";
import { isRow, rows, text } from "./values";

const images = new Map<string, Promise<string>>();
function loadImage(url: string) {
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
  if (safe) void api.openLink(safe).catch(() => {});
}

function Link({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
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
      case "strong":
        return (
          <strong key={index}>
            <Inlines nodes={node.children} />
          </strong>
        );
      case "em":
        return (
          <em key={index}>
            <Inlines nodes={node.children} />
          </em>
        );
      case "strike":
        return (
          <s key={index}>
            <Inlines nodes={node.children} />
          </s>
        );
      case "link":
        return (
          <Link key={index} href={node.href}>
            <Inlines nodes={node.children} />
          </Link>
        );
      case "image":
        return <RemoteImage key={index} url={node.href} alt={node.alt} />;
      case "break":
        return <br key={index} />;
    }
  });
}

export const CodeText = memo(function CodeText({
  source,
  language,
}: {
  source: string;
  language: string;
}) {
  const tokens = useMemo(() => highlight(source, language), [source, language]);
  return tokens.map((token, index) =>
    token.kind === "plain" ? (
      token.text
    ) : (
      <span key={index} className={`gx-${token.kind}`}>
        {token.text}
      </span>
    ),
  );
});

export function CodeBlock({
  source,
  language,
}: {
  source: string;
  language: string;
}) {
  return (
    <figure className="gx-code">
      <figcaption>
        <span>{language}</span>
        <CopyButton value={() => source} />
      </figcaption>
      <pre tabIndex={0}>
        <code>
          <CodeText source={source} language={language} />
        </code>
      </pre>
    </figure>
  );
}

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
    (text(value.title) || text(value.fact) || text(value.name) || text(value.path) || place) +
    temperature;
  return (
    <div className="gx-card-line">
      <Icon name={icon} />
      <span>{label}</span>
      {detail && <strong>{detail}</strong>}
    </div>
  );
}

function Blocks({ blocks }: { blocks: readonly Block[] }): ReactNode {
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
          <Tag key={index}>
            <Inlines nodes={block.children} />
          </Tag>
        );
      }
      case "code":
        return block.language.startsWith("genyxo-") ? (
          block.closed && (
            <Card key={index} kind={block.language} source={block.text} />
          )
        ) : (
          <CodeBlock
            key={index}
            source={block.text}
            language={block.language}
          />
        );
      case "quote":
        return (
          <blockquote key={index}>
            <Blocks blocks={block.blocks} />
          </blockquote>
        );
      case "list": {
        const items = block.items.map((item, position) => (
          <li
            key={position}
            className={item.checked === null ? undefined : "is-task"}
          >
            {item.checked !== null && (
              <span className="gx-check" data-checked={item.checked}>
                {item.checked && <Icon name="check" />}
              </span>
            )}
            {item.blocks.length === 1 && item.blocks[0].kind === "paragraph" ? (
              <Inlines nodes={item.blocks[0].children} />
            ) : (
              <div>
                <Blocks blocks={item.blocks} />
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
          <div key={index} className="gx-table" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {block.head.map((cell, column) => (
                    <th key={column}>
                      <Inlines nodes={cell} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, line) => (
                  <tr key={line}>
                    {row.map((cell, column) => (
                      <td key={column}>
                        <Inlines nodes={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case "rule":
        return <hr key={index} />;
    }
  });
}

const Part = memo(function Part({ source }: { source: string }) {
  return <Blocks blocks={parseMarkdown(source)} />;
});

export const Markdown = memo(function Markdown({ source }: { source: string }) {
  const parts = useMemo(() => splitBlocks(source), [source]);
  return (
    <div className="gx-prose">
      {parts.map((part, index) => (
        <Part key={index} source={part} />
      ))}
    </div>
  );
});
