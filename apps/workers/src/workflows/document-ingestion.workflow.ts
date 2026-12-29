import { patched, proxyActivities } from "@temporalio/workflow";
import type * as ingestionActivities from "../activities/ingestion.activities";
import type {
  DocumentIngestionInput,
  DocumentIngestionOutput,
} from "../shared/types";

const activities = proxyActivities<typeof ingestionActivities>({
  startToCloseTimeout: "5 minutes",
  heartbeatTimeout: "1 minute",
  retry: {
    initialInterval: "3s",
    backoffCoefficient: 2,
    maximumInterval: "30s",
    maximumAttempts: 3,
    nonRetryableErrorTypes: ["DocumentValidationError", "DocumentMemoryLimitError"],
  },
});

const reports = proxyActivities<typeof ingestionActivities>({
  startToCloseTimeout: "30 seconds",
  retry: {
    initialInterval: "3s",
    backoffCoefficient: 2,
    maximumInterval: "5 minutes",
    maximumAttempts: 30,
  },
});

/**
 * Offloads PDF/DOCX/OCR parsing, chunking, and embedding generation from the API process.
 */
export async function DocumentIngestionWorkflow(
  input: DocumentIngestionInput,
): Promise<DocumentIngestionOutput> {
  try {
    if (patched("document-by-reference")) {
      const ingested = await activities.ingestDocument({
        sourceId: input.sourceId,
        userId: input.userId,
        projectId: input.projectId,
        title: input.title,
        mimeType: input.mimeType ?? null,
        ...(input.fileBase64 ? { fileBase64: input.fileBase64 } : {}),
        maxCharacters: input.maxCharacters ?? 2_000_000,
        maxMemoryMb: input.maxMemoryMb ?? 512,
      });
      return { sourceId: input.sourceId, status: "ready", ...ingested };
    }

    const extracted = await activities.extractDocumentPages({
      sourceId: input.sourceId,
      userId: input.userId,
      kind: input.kind,
      title: input.title,
      mimeType: input.mimeType ?? null,
      fileBase64: input.fileBase64,
      url: input.url ?? null,
      externalId: input.externalId ?? null,
      maxCharacters: input.maxCharacters ?? 2_000_000,
      maxMemoryMb: input.maxMemoryMb ?? 512,
    });

    const chunked = await activities.chunkAndEmbedDocument({
      sourceId: input.sourceId,
      pages: extracted.pages,
      paged: extracted.paged,
    });

    await activities.persistDocumentChunks({
      sourceId: input.sourceId,
      userId: input.userId,
      projectId: input.projectId,
      title: extracted.title,
      mimeType: extracted.mimeType ?? input.mimeType ?? null,
      size: extracted.size,
      pages: extracted.paged ? extracted.pages.length : 0,
      characters: extracted.characters,
      chunks: chunked.chunks,
    });

    return {
      sourceId: input.sourceId,
      status: "ready",
      pages: extracted.paged ? extracted.pages.length : 0,
      chunks: chunked.chunks.length,
      characters: extracted.characters,
      embeddingsGenerated: chunked.embeddingsGenerated,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Document ingestion failed";
    await reports.markDocumentFailed({
      sourceId: input.sourceId,
      error: message,
    });
    return {
      sourceId: input.sourceId,
      status: "failed",
      pages: 0,
      chunks: 0,
      characters: 0,
      embeddingsGenerated: 0,
      error: message,
    };
  }
}
