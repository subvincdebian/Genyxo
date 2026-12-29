import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Marked, type Tokens } from "marked";
import { SITE_URL } from "@/shared/config/site";
import { isOwnPicture, pictureHost } from "@/shared/lib/answer-html";
import { loadSharedChat, plainText, splitSources } from "./data";
import { Localized } from "@/shared/i18n";
import { CHAT_MODELS } from "@/entities/chat-model";
import { ShareFrame } from "./share-frame";
import { ShareNotice, SharedOn } from "./share-text";

type Props = { params: Promise<{ token: string }> };

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
const safeUrl = (href: string) => /^(?:https?:|mailto:)/i.test(href) || isOwnPicture(href) ? href : "";

/** Answers are Markdown; raw HTML is shown as text and only web links survive. */
const markdown = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html(token: Tokens.HTML | Tokens.Tag) { return escapeHtml(token.text); },
    link(this: { parser: { parseInline: (tokens: Tokens.Generic[]) => string } }, token: Tokens.Link) {
      const href = safeUrl(token.href);
      const text = this.parser.parseInline(token.tokens);
      if (!href) return text;
      const cite = /^\[?\d{1,2}\]?$/.test(token.text) ? ` class="cite"` : "";
      const label = cite ? escapeHtml(new URL(href, "https://x").hostname.replace(/^www\./, "")) : text;
      return `<a href="${escapeHtml(href)}"${cite} target="_blank" rel="noopener noreferrer nofollow">${label}</a>`;
    },
    image(token: Tokens.Image) {
      if (token.href.startsWith("/api/") && isOwnPicture(token.href)) return `<img src="${escapeHtml(token.href)}" alt="${escapeHtml(token.text)}" loading="lazy">`;
      return /^https:\/\//i.test(token.href) ? `<a href="${escapeHtml(token.href)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(token.text || pictureHost(token.href))}</a>` : escapeHtml(token.text);
    },
  },
});

function modelName(id: string | undefined): string {
  if (!id || id === "auto") return "";
  return CHAT_MODELS.find((model) => model.id === id)?.label ?? id.split("/").at(-1) ?? id;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const result = await loadSharedChat(token);
  if (result.state !== "ready")
    return {
      title: result.state === "missing" ? "Shared chat not found" : "Shared chat did not load",
      robots: { index: false, follow: false },
    };
  const { chat } = result;
  const answer = chat.messages.find((message) => message.role === "assistant");
  const description = plainText(answer?.content || chat.messages[0]?.content || "").slice(0, 180) || "A conversation shared from Genyxo.";
  return {
    metadataBase: new URL(SITE_URL),
    title: `${chat.title}`,
    description,
    robots: { index: false, follow: false },
    openGraph: { type: "article", siteName: "Genyxo", title: chat.title, description, url: `/share/${token}` },
    twitter: { card: "summary_large_image", title: chat.title, description },
  };
}

export default async function SharedChatPage({ params }: Props) {
  const { token } = await params;
  const result = await loadSharedChat(token);
  if (result.state === "missing") notFound();
  if (result.state === "unavailable") return <ShareFrame><ShareNotice kind="problem" /></ShareFrame>;
  const { chat } = result;
  return <ShareFrame>
    <main className="gx-share-main">
      <div className="gx-share-intro">
        <h1>{chat.title}</h1>
        <SharedOn date={chat.sharedAt} />
      </div>
      <ol className="gx-share-thread">
        {chat.messages.map((message) => {
          if (message.role === "user") return <li key={message.id} className="gx-share-user">
            {message.attachments.length > 0 && <div className="gx-share-files">{message.attachments.map((name) => <span key={name}>{name}</span>)}</div>}
            {message.content && <p>{message.content}</p>}
          </li>;
          const { text, sources } = splitSources(message.content);
          const model = modelName(message.model);
          return <li key={message.id} className="gx-share-answer">
            {model && <p className="gx-share-model">{model}</p>}
            <div className="gx-share-md" dangerouslySetInnerHTML={{ __html: markdown.parse(text) as string }} />
            {sources.length > 0 && <details className="gx-share-sources"><summary><Localized as="span" translationKey="share.sources">Sources</Localized> · {sources.length}</summary><ul>{sources.map((source) => <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer nofollow"><strong>{source.title}</strong><small>{new URL(source.url).hostname.replace(/^www\./, "")}</small></a></li>)}</ul></details>}
          </li>;
        })}
      </ol>
      <footer className="gx-share-foot">
        <Localized as="p" translationKey="share.copy">This is a copy of a conversation shared from Genyxo. Messages added after sharing are not included.</Localized>
        <Link href="/chat" className="gx-share-cta is-large"><Localized as="span" translationKey="share.start">Start your own chat</Localized></Link>
      </footer>
    </main>
  </ShareFrame>;
}
