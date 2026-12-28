"use client";
import { useEffect, useState } from "react";
import { useLanguage } from "@/shared/i18n";

const KINDS = ["image", "video", "speech", "music"] as const;
type Kind = (typeof KINDS)[number];
type Media = Readonly<{ id: string; kind: Kind; status: string; title: string }>;
const ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
const PERIOD = 5_000;

export function readMediaCard(value: object): Media | null {
  const { id, kind, status, title } = value as Readonly<Record<string, unknown>>;
  const known = KINDS.find((item) => item === kind);
  return known && typeof id === "string" && ID.test(id)
    ? { id, kind: known, status: typeof status === "string" ? status : "ready", title: typeof title === "string" ? title : "" }
    : null;
}

export function MediaCard({ media }: { media: Media }) {
  const { t } = useLanguage();
  const [status, setStatus] = useState(media.status);
  const pending = status === "pending";

  useEffect(() => {
    if (!pending) return;
    let timer = 0;
    let current = true;
    const look = async () => {
      const response = await fetch(`/api/chat/media/${media.id}/status`, { credentials: "same-origin" }).catch(() => null);
      const next = response?.ok ? ((await response.json().catch(() => ({}))) as { status?: unknown }).status : null;
      if (!current) return;
      if (typeof next === "string" && next !== "pending") setStatus(next);
      else timer = window.setTimeout(look, PERIOD);
    };
    void look();
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [media.id, pending]);

  const names: Readonly<Record<Kind, string>> = {
    image: t("chat.media.image", "Picture"),
    video: t("chat.media.video", "Video"),
    speech: t("chat.media.speech", "Speech"),
    music: t("chat.media.music", "Music"),
  };
  const source = `/api/chat/media/${media.id}`;
  const ready = !pending && status !== "failed";
  return (
    <section className="gx-media-card" data-kind={media.kind} data-status={status} aria-label={`${names[media.kind]}: ${media.title}`}>
      <header className="gx-media-head">
        <span className="gx-media-kind">{names[media.kind]}</span>
        <span className="gx-media-title" title={media.title}>{media.title}</span>
        {ready && <a className="gx-media-download" href={source} download>{t("chat.media.download", "Download")}</a>}
      </header>
      <div className="gx-media-body">
        {pending && <div className="gx-media-wait" role="status">{t("chat.media.wait", "This takes one to three minutes. You can leave this page.")}</div>}
        {status === "failed" && t("chat.media.failed", "It could not be made. Your credits were returned.")}
        {ready && media.kind === "image" && <img src={source} alt={media.title} loading="lazy" />}
        {ready && media.kind === "video" && <video src={source} controls playsInline preload="metadata" />}
        {ready && (media.kind === "speech" || media.kind === "music") && <audio src={source} controls preload="metadata" />}
      </div>
    </section>
  );
}
