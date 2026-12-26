"use client";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceIcon } from "@/shared/ui/workspace";

const formats = {
  doc: [["pdf", "PDF"], ["docx", "Word"]],
  slides: [["pptx", "PowerPoint"], ["pdf", "PDF"]],
  sheet: [["xlsx", "Excel"], ["csv", "CSV"]],
} as const;
type Kind = keyof typeof formats;
type File = Readonly<{ id: string; kind: Kind; title: string; whole: boolean }>;
const isKind = (value: unknown): value is Kind => typeof value === "string" && Object.hasOwn(formats, value);
const ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;

export function readFileCard(value: object): File | null {
  const { id, kind, title, whole } = value as Readonly<Record<string, unknown>>;
  return isKind(kind) && typeof id === "string" && ID.test(id)
    ? { id, kind, title: typeof title === "string" ? title : "", whole: whole !== false }
    : null;
}

export function FileCard({ file }: { file: File }) {
  const { t } = useLanguage();
  const labels: Readonly<Record<Kind, string>> = {
    doc: t("fileCard.doc", "Document"),
    slides: t("fileCard.slides", "Presentation"),
    sheet: t("fileCard.sheet", "Spreadsheet"),
  };
  const label = labels[file.kind];
  const link = (format: string) => `/api/chat/artifacts/${file.kind}/${file.id}?format=${format}`;
  return (
    <div className="gx-file-card">
      <WorkspaceIcon name="file" size={22} />
      <span>
        <strong>{file.title || label}</strong>
        <small>{file.whole ? label : t("fileCard.partial", "Not finished")}</small>
      </span>
      {formats[file.kind].map(([format, name]) => (
        <a key={format} href={link(format)} download aria-label={`${t("fileCard.download", "Download")} ${name}`}>
          {name}
        </a>
      ))}
    </div>
  );
}
