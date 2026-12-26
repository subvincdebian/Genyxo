import { api } from "./api";
import { encode } from "./attachments";
import { desktopState } from "./desktop-store";

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function place(blob: Blob, name: string) {
  const state = await desktopState();
  if (!state?.prefs.askWhere && !state?.prefs.downloads) {
    download(blob, name);
    return;
  }
  try {
    await api.saveBytes(name, encode(new Uint8Array(await blob.arrayBuffer())));
  } catch {
    download(blob, name);
  }
}

export function saveFile(data: Blob | string, name: string) {
  void place(
    typeof data === "string"
      ? new Blob([data], { type: "text/plain;charset=utf-8" })
      : data,
    name,
  );
}
