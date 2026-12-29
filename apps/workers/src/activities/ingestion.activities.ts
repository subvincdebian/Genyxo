import { ApplicationFailure, Context, log, sleep } from "@temporalio/activity";
import pdfParse from "pdf-parse";
import type { IngestedDocument } from "../shared/types";
import { docxText, htmlText } from "./document-text";
import { BACKEND_URL, internalHeaders, report } from "./report";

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

function readDocx(buffer: Buffer, maxChars: number): string {
  try {
    return docxText(buffer, maxChars);
  } catch {
    throw ApplicationFailure.nonRetryable(
      "This document is damaged or too large to read.",
      "DocumentValidationError",
    );
  }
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
  if (input.kind !== "file" || !input.fileBase64) {
    throw ApplicationFailure.nonRetryable(
      "Unsupported ingestion payload: missing fileBase64",
      "DocumentValidationError",
    );
  }

  return readDocument(Buffer.from(input.fileBase64, "base64"), input);
}

async function readDocument(
  buffer: Buffer,
  input: {
    sourceId: number;
    title: string;
    mimeType: string | null;
    maxCharacters: number;
    maxMemoryMb: number;
  },
) {
  Context.current().heartbeat({ sourceId: input.sourceId, stage: "extract" });
  assertMemoryLimit(input.maxMemoryMb);
  const lower = input.title.toLowerCase();
  const mime = input.mimeType || "";

  let pages: string[];
  let paged = false;

  if (mime === "application/pdf" || lower.endsWith(".pdf")) {
    pages = await parsePdfPages(buffer);
    paged = true;
  } else if (lower.endsWith(".docx") || mime.includes("wordprocessingml")) {
    pages = [readDocx(buffer, input.maxCharacters)];
  } else if (/\.(html?|xhtml)$/.test(lower) || mime === "text/html") {
    pages = [htmlText(buffer.toString("utf8"))];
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

  const chunks = splitPages(input.pages, input.paged);
  const embeddingsGenerated = await embedChunks(input.sourceId, chunks);
  return { chunks, embeddingsGenerated };
}

function splitPages(pages: string[], paged: boolean): DocumentChunkPayload[] {
  const chunks: DocumentChunkPayload[] = [];
  const CHUNK_SIZE = 1200;
  const OVERLAP = 150;
  let ordinal = 0;

  for (let i = 0; i < pages.length; i++) {
    const pageText = pages[i].trim();
    if (!pageText) continue;
    let offset = 0;
    while (offset < pageText.length) {
      const slice = pageText.slice(offset, offset + CHUNK_SIZE).trim();
      if (slice) {
        chunks.push({
          ordinal: ordinal++,
          page: paged ? i + 1 : null,
          heading: null,
          text: slice,
        });
      }
      if (offset + CHUNK_SIZE >= pageText.length) break;
      offset += CHUNK_SIZE - OVERLAP;
    }
  }

  return chunks;
}

async function embedChunks(
  sourceId: number,
  chunks: DocumentChunkPayload[],
): Promise<number> {
  let embeddingsGenerated = 0;
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  const embeddingModel =
    process.env.EMBEDDING_MODEL || "text-embedding-3-small";

  if (openaiKey && chunks.length > 0) {
    const BATCH_SIZE = 32;
    for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
      Context.current().heartbeat({
        sourceId,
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
      if (!response.ok) throw new EmbeddingError(response.status);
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

  return embeddingsGenerated;
}

class EmbeddingError extends Error {
  constructor(readonly status: number) {
    super(`Embeddings failed (${status})`);
  }
}

const EMBEDDING_ATTEMPTS = 3;

async function embedOrMark(
  sourceId: number,
  chunks: DocumentChunkPayload[],
): Promise<{ generated: number; failed: boolean }> {
  for (let attempt = 1; ; attempt++) {
    try {
      return { generated: await embedChunks(sourceId, chunks), failed: false };
    } catch (error) {
      const refused =
        error instanceof EmbeddingError &&
        error.status < 500 &&
        error.status !== 429;
      if (refused || attempt === EMBEDDING_ATTEMPTS) {
        log.warn("Embeddings are missing for a document", {
          sourceId,
          reason: error instanceof Error ? error.message : "unknown",
        });
        return { generated: 0, failed: true };
      }
      await sleep(1_000 * 2 ** attempt);
    }
  }
}

async function downloadDocument(sourceId: number): Promise<Buffer> {
  const response = await fetch(
    `${BACKEND_URL}/internal/workers/knowledge/${sourceId}/file`,
    { headers: internalHeaders(), signal: AbortSignal.timeout(60_000) },
  );
  if (response.status === 404)
    throw ApplicationFailure.nonRetryable(
      "The uploaded file is no longer stored",
      "DocumentValidationError",
    );
  if (!response.ok)
    throw new Error(`Reading the uploaded file failed (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

const PERSIST_BATCH = 200;

export async function ingestDocument(input: {
  sourceId: number;
  userId: number;
  projectId: number;
  title: string;
  mimeType: string | null;
  fileBase64?: string;
  maxCharacters: number;
  maxMemoryMb: number;
}): Promise<IngestedDocument> {
  const buffer = input.fileBase64
    ? Buffer.from(input.fileBase64, "base64")
    : await downloadDocument(input.sourceId);
  const document = await readDocument(buffer, input);
  const chunks = splitPages(document.pages, document.paged);
  const embeddings = await embedOrMark(input.sourceId, chunks);
  const pages = document.paged ? document.pages.length : 0;

  for (let from = 0; from < chunks.length; from += PERSIST_BATCH) {
    await persistDocumentChunks({
      sourceId: input.sourceId,
      userId: input.userId,
      projectId: input.projectId,
      title: document.title,
      mimeType: document.mimeType,
      size: document.size,
      pages,
      characters: document.characters,
      chunks: chunks
        .slice(from, from + PERSIST_BATCH)
        .map(({ embedding: _embedding, ...chunk }) => chunk),
      from,
      total: chunks.length,
      embeddingsFailed: embeddings.failed,
    });
  }

  return {
    pages,
    chunks: chunks.length,
    characters: document.characters,
    embeddingsGenerated: embeddings.generated,
    ...(embeddings.failed ? { embeddingsFailed: true } : {}),
  };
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
  from?: number;
  total?: number;
  embeddingsFailed?: boolean;
}): Promise<void> {
  Context.current().heartbeat({ sourceId: input.sourceId, stage: "persist" });

  const response = await fetch(
    `${BACKEND_URL}/internal/workers/knowledge/persist`,
    {
      method: "POST",
      headers: internalHeaders(
        `knowledge:persist:${input.sourceId}:${input.from ?? 0}`,
      ),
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
  await report("knowledge/fail", `knowledge:fail:${input.sourceId}`, input);
}
