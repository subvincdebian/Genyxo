import { api } from "./api";
import { artifactFormats, kindOf, type ArtifactFormat } from "./artifact-types";
import { blobOf } from "./attachments";
import type { LibraryItem } from "./contracts";
import { openExternal } from "./Markdown";
import { saveFile } from "./save-file";

export async function downloadArtifact(id: string, format: ArtifactFormat) {
  const file = await api.exportArtifact(id, format);
  saveFile(blobOf(`data:${file.mime};base64,${file.data}`), file.name);
  return file.name;
}

export async function download(item: LibraryItem) {
  if (item.artifactId) {
    await downloadArtifact(
      item.artifactId,
      artifactFormats[kindOf(item.url)][0],
    );
    return;
  }
  const full = item.content ? item : await api.libraryItem(item.id);
  const name = item.name.split("/").at(-1) ?? item.name;
  const named = (extension: string) =>
    /\.\w{1,5}$/.test(name) ? name : `${name}.${extension}`;
  if (full.content) {
    saveFile(full.content, named("md"));
    return;
  }
  const picture =
    item.type === "image" && full.url ? await api.image(full.url) : null;
  if (picture)
    saveFile(
      blobOf(picture),
      named(/^data:image\/(\w+)/.exec(picture)?.[1] ?? "png"),
    );
  else if (full.url) openExternal(full.url);
}
