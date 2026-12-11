import { ApplicationFailure, Context } from "@temporalio/activity";
import pdfParse from "pdf-parse";
import { inflateRawSync } from "zlib";

const BACKEND_URL = process.env.BACKEND_INTERNAL_URL || "http://localhost:3000";
const INTERNAL_TOKEN = process.env.INTERNAL_WORKER_TOKEN || "";

function internalHeaders(idempotencyKey?: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    ...(INTERNAL_TOKEN ? { "x-worker-token": INTERNAL_TOKEN } : {}),
    ...(idempotencyKey ? { "x-idempotency-key": idempotencyKey } : {}),
  };
}

function assertMemoryLimit(maxMemoryMb: number) {
  const rssMb = process.memoryUsage().rss / (1024 * 1024);
  if (rssMb > maxMemoryMb) {
    throw ApplicationFailure.nonRetryable(
      `Worker memory limit exceeded (${Math.round(rssMb)}MB > ${maxMemoryMb}MB)`,
      "DocumentMemoryLimitError",
    );
  }
}

async function parsePdfPages(buffer: Buffer): Promise<string[]> {
  const pages: string[] = [];
  await pdfParse(buffer, {
    pagerender: async (page: any) => {
      const content = await page.getTextContent({
        normalizeWhitespace: false,
        disableCombineTextItems: false,
      });
      let lastY: number | undefined;
      let text = "";
      for (const item of content.items as {
        str: string;
        transform: number[];
      }[]) {
        const y = item.transform?.[5];
        text += lastY === undefined || y === lastY ? item.str : `\n${item.str}`;
        lastY = y;
      }
      pages.push(text);
      return text;
    },
  });
  return pages;
}

/** Minimal ZIP/DOCX XML text extractor (mirrors backend project-files.ts without coupling). */
function extractDocxText(buffer: Buffer, maxChars: number): string {
  const entries: Buffer[] = [];
  let offset = 0;
  while (offset + 30 < buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) break;
    const compression = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLen).toString("utf8");
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compressedSize;
    if (name === "word/document.xml" && dataEnd <= buffer.length) {
      const raw = buffer.subarray(dataStart, dataEnd);
      entries.push(compression === 8 ? inflateRawSync(raw) : raw);
      break;
    }
    offset = dataEnd;
  }
  if (!entries.length) return "";
  return entries[0]
    .toString("utf8")
    .replace(/<w:p[^>]*>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+\n/g, "\n")
    .trim()
    .slice(0, maxChars);
}

export async function extractDocumentPages(input: {
  sourceId: number;
  userId: number;
  kind: "file" | "url" | "gdrive" | "notion";
  title: string;
  mimeType: string | null;
  fileBase64?: string;
  url: string | null;
  externalId: string | null;
  maxCharacters: number;
  maxMemoryMb: number;
}): Promise<{
  title: string;
  pages: string[];
  paged: boolean;
  mimeType: string | null;
  size: number;
  characters: number;
}> {
  Context.current().heartbeat({ sourceId: input.sourceId, stage: "extract" });
  assertMemoryLimit(input.maxMemoryMb);

  if (input.kind !== "file" || !input.fileBase64) {
    throw ApplicationFailure.nonRetryable(
      "Unsupported ingestion payload: missing fileBase64",
      "DocumentValidationError",
    );
  }

  const buffer = Buffer.from(input.fileBase64, "base64");
  const lower = input.title.toLowerCase();
  const mime = input.mimeType || "";

  let pages: string[];
  let paged = false;

  if (mime === "application/pdf" || lower.endsWith(".pdf")) {
    pages = await parsePdfPages(buffer);
    paged = true;
  } else if (lower.endsWith(".docx") || mime.includes("wordprocessingml")) {
    pages = [extractDocxText(buffer, input.maxCharacters)];
  } else if (/\.(html?|xhtml)$/.test(lower) || mime === "text/html") {
    pages = [
      buffer
        .toString("utf8")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    ];
  } else {
    pages = [buffer.toString("utf8")];
  }

  const characters = pages.reduce((sum, p) => sum + p.length, 0);
  if (!characters) {
    throw ApplicationFailure.nonRetryable(
      "No text was found in this file. Scanned PDFs need text recognition first.",
      "DocumentValidationError",
    );
  }
  if (characters > input.maxCharacters) {
    throw ApplicationFailure.nonRetryable(
      `Document exceeds max characters (${input.maxCharacters})`,
      "DocumentValidationError",
    );
  }

  return {
    title: input.title,
    pages,
    paged,
    mimeType: input.mimeType,
    size: buffer.length,
    characters,
  };
}

export interface DocumentChunkPayload {
  ordinal: number;
  page: number | null;
  heading: string | null;
  text: string;
  embedding?: number[];
}

export async function chunkAndEmbedDocument(input: {
  sourceId: number;
  pages: string[];
  paged: boolean;
}): Promise<{ chunks: DocumentChunkPayload[]; embeddingsGenerated: number }> {
  Context.current().heartbeat({ sourceId: input.sourceId, stage: "chunk" });

  const chunks: DocumentChunkPayload[] = [];
  const CHUNK_SIZE = 1200;
  const OVERLAP = 150;
  let ordinal = 0;

  for (let i = 0; i < input.pages.length; i++) {
    const pageText = input.pages[i].trim();
    if (!pageText) continue;
    let offset = 0;
    while (offset < pageText.length) {
      const slice = pageText.slice(offset, offset + CHUNK_SIZE).trim();
      if (slice) {
        chunks.push({
          ordinal: ordinal++,
          page: input.paged ? i + 1 : null,
          heading: null,
          text: slice,
        });
      }
      if (offset + CHUNK_SIZE >= pageText.length) break;
      offset += CHUNK_SIZE - OVERLAP;
    }
  }

  let embeddingsGenerated = 0;
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  const embeddingModel =
    process.env.EMBEDDING_MODEL || "text-embedding-3-small";

  if (openaiKey && chunks.length > 0) {
    const BATCH_SIZE = 32;
    for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
      Context.current().heartbeat({
        sourceId: input.sourceId,
        stage: "embed",
        batch: i / BATCH_SIZE + 1,
      });
      const batch = chunks.slice(i, i + BATCH_SIZE);
      const response = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: embeddingModel,
          input: batch.map((c) => c.text),
        }),
        signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) {
        const json = (await response.json()) as {
          data?: Array<{ index: number; embedding: number[] }>;
        };
        for (const item of json.data || []) {
          if (batch[item.index] && Array.isArray(item.embedding)) {
            batch[item.index].embedding = item.embedding;
            embeddingsGenerated++;
          }
        }
      }
    }
  }

  return { chunks, embeddingsGenerated };
}

export async function persistDocumentChunks(input: {
  sourceId: number;
  userId: number;
  projectId: number;
  title: string;
  mimeType: string | null;
  size: number;
  pages: number;
  characters: number;
  chunks: DocumentChunkPayload[];
}): Promise<void> {
  Context.current().heartbeat({ sourceId: input.sourceId, stage: "persist" });

  const response = await fetch(
    `${BACKEND_URL}/internal/workers/knowledge/persist`,
    {
      method: "POST",
      headers: internalHeaders(`knowledge:persist:${input.sourceId}`),
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(60_000),
    },
  );

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `Persist document chunks failed (${response.status}): ${text.slice(0, 200)}`,
    );
  }
}

export async function markDocumentFailed(input: {
  sourceId: number;
  error: string;
}): Promise<void> {
  await fetch(`${BACKEND_URL}/internal/workers/knowledge/fail`, {
    method: "POST",
    headers: internalHeaders(`knowledge:fail:${input.sourceId}`),
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => undefined);
}
