export const FILE_LIMIT = 3_000_000;

const documents: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

function encode(bytes: Uint8Array) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

export type ReadDocument = { name: string; mime_type: string; size: number; data: string };

export async function readDocument(file: File): Promise<ReadDocument | null> {
  if (!file.size || file.size > FILE_LIMIT) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let type = documents[file.name.split(".").at(-1)?.toLowerCase() ?? ""];
  if (!type) {
    if (bytes.subarray(0, 8_192).includes(0)) return null;
    try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return null; }
    type = "text/plain";
  }
  return { name: file.name, mime_type: type, size: file.size, data: encode(bytes) };
}
