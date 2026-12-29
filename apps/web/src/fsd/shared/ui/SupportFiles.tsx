"use client";
import { useRef } from "react";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceIcon } from "./workspace";
import styles from "./SupportFiles.module.css";

const MAX_FILES = 3;
const MAX_BYTES = 1_400_000;

export interface Upload {
  name: string;
  data: string;
}

const sizeOf = (upload: Upload) => Math.floor((upload.data.length * 3) / 4);

function readFile(file: File) {
  return new Promise<Upload>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("unreadable"));
    reader.onload = () =>
      resolve({
        name: file.name,
        data: String(reader.result).split(",")[1] ?? "",
      });
    reader.readAsDataURL(file);
  });
}

export async function readUploads(known: Upload[], picked: File[]) {
  const fresh = picked.filter(
    ({ name }) => !known.some((file) => file.name === name),
  );
  const size =
    known.reduce((sum, file) => sum + sizeOf(file), 0) +
    fresh.reduce((sum, file) => sum + file.size, 0);
  if (known.length + fresh.length > MAX_FILES || size > MAX_BYTES)
    throw new Error("too much");
  return [...known, ...(await Promise.all(fresh.map(readFile)))];
}

export function AttachButton({ onPick }: { onPick: (files: File[]) => void }) {
  const { t } = useLanguage();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className={styles.attach}
        onClick={() => input.current?.click()}
      >
        <WorkspaceIcon name="plus" size={16} />
        {t("support.attach", "Attach files")}
      </button>
      <input
        ref={input}
        hidden
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp,image/gif,.pdf,.txt,.md,.csv,.docx,.xlsx,.pptx"
        onChange={(event) => {
          onPick([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
    </>
  );
}

export function AttachedFiles({
  files,
  remove,
}: {
  files: Upload[];
  remove: (name: string) => void;
}) {
  const { t } = useLanguage();
  if (!files.length) return null;
  return (
    <ul className={styles.files}>
      {files.map(({ name }) => (
        <li key={name}>
          <span>{name}</span>
          <button
            type="button"
            aria-label={`${t("support.remove_file", "Remove file")}: ${name}`}
            onClick={() => remove(name)}
          >
            <WorkspaceIcon name="close" size={14} />
          </button>
        </li>
      ))}
    </ul>
  );
}
