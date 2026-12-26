"use client";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceIcon } from "@/shared/ui/workspace";

type File = Readonly<{ id: string; title: string; whole: boolean }>;
const ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;

export function readFileCard(value: object): File | null {
  const { id, kind, title, whole } = value as Readonly<Record<string, unknown>>;
  return kind === "doc" && typeof id === "string" && ID.test(id)
    ? { id, title: typeof title === "string" ? title : "", whole: whole !== false }
    : null;
}

export function FileCard({ file }: { file: File }) {
  const { t } = useLanguage();
  const label = t("fileCard.doc", "Document");
  const link = (format: string) => `/api/chat/artifacts/doc/${file.id}?format=${format}`;
  return (
    <div className="gx-file-card">
      <WorkspaceIcon name="file" size={22} />
      <span>
        <strong>{file.title || label}</strong>
        <small>{file.whole ? label : t("fileCard.partial", "Not finished")}</small>
      </span>
      {[
        ["pdf", "PDF"],
        ["docx", "Word"],
      ].map(([format, name]) => (
        <a key={format} href={link(format)} download aria-label={`${t("fileCard.download", "Download")} ${name}`}>
          {name}
        </a>
      ))}
    </div>
  );
}
