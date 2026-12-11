import { ApplicationFailure, Context } from "@temporalio/activity";

const BACKEND_URL = process.env.BACKEND_INTERNAL_URL || "http://localhost:3000";
const INTERNAL_TOKEN = process.env.INTERNAL_WORKER_TOKEN || "";
const FAL_KEY = process.env.FAL_KEY || "";

function internalHeaders(idempotencyKey?: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    ...(INTERNAL_TOKEN ? { "x-worker-token": INTERNAL_TOKEN } : {}),
    ...(idempotencyKey ? { "x-idempotency-key": idempotencyKey } : {}),
  };
}

function assertFalQueueUrl(raw: string): string {
  const parsed = new URL(raw);
  if (parsed.origin !== "https://queue.fal.run") {
    throw ApplicationFailure.nonRetryable(
      "Unexpected fal.ai queue URL origin",
      "MediaProviderFatalError",
    );
  }
  return parsed.toString();
}

export async function reserveMediaCredits(input: {
  idempotencyKey: string;
  mediaId: string;
  userId: number;
  cost: number;
  kind: string;
  model: string;
}): Promise<{ reserved: boolean }> {
  const response = await fetch(`${BACKEND_URL}/internal/workers/media/reserve`, {
    method: "POST",
    headers: internalHeaders(input.idempotencyKey),
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(15_000),
  });

  if (response.status === 402) {
    throw ApplicationFailure.nonRetryable(
      `Not enough credits for ${input.kind}`,
      "InsufficientCreditsError",
    );
  }

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Reserve credits failed (${response.status}): ${text.slice(0, 200)}`);
  }

  return (await response.json()) as { reserved: boolean };
}

export async function submitMediaJob(input: {
  idempotencyKey: string;
  mediaId: string;
  model: string;
  prompt: string;
  aspectRatio?: string;
}): Promise<{ jobId: string; statusUrl: string; responseUrl: string }> {
  if (!FAL_KEY) {
    throw ApplicationFailure.nonRetryable(
      "FAL_KEY is not configured on worker",
      "MediaProviderFatalError",
    );
  }

  const response = await fetch(`https://queue.fal.run/${input.model}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Key ${FAL_KEY}`,
    },
    body: JSON.stringify({
      prompt: input.prompt,
      aspect_ratio: input.aspectRatio === "9:16" ? "9:16" : "16:9",
      duration: "8s",
      generate_audio: true,
    }),
    signal: AbortSignal.timeout(30_000),
  });

  const job = (await response.json().catch(() => ({}))) as {
    request_id?: string;
    status_url?: string;
    response_url?: string;
    detail?: string;
  };

  if (!response.ok || !job.request_id) {
    throw new Error(String(job?.detail || `fal.ai error ${response.status}`).slice(0, 200));
  }

  return {
    jobId: String(job.request_id),
    statusUrl: assertFalQueueUrl(String(job.status_url || "")),
    responseUrl: assertFalQueueUrl(String(job.response_url || "")),
  };
}

export async function pollMediaJobStatus(input: {
  mediaId: string;
  statusUrl: string;
  responseUrl: string;
}): Promise<{
  status: "IN_QUEUE" | "IN_PROGRESS" | "COMPLETED" | "FAILED";
  resultUrl?: string;
  error?: string;
}> {
  Context.current().heartbeat({ mediaId: input.mediaId, stage: "poll" });

  const safeStatusUrl = assertFalQueueUrl(input.statusUrl);
  const safeResponseUrl = assertFalQueueUrl(input.responseUrl);
  const headers = { Authorization: `Key ${FAL_KEY}` };

  const statusResp = await fetch(safeStatusUrl, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  const statusData = (await statusResp.json().catch(() => ({}))) as {
    status?: string;
    error?: string;
  };

  if (statusData.status === "COMPLETED") {
    const resultResp = await fetch(safeResponseUrl, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    const resultData = (await resultResp.json().catch(() => ({}))) as {
      video?: { url?: string };
    };
    return {
      status: "COMPLETED",
      resultUrl: resultData.video?.url,
    };
  }

  if (statusData.status === "FAILED" || statusData.status === "ERROR") {
    return {
      status: "FAILED",
      error: statusData.error || "The video job did not finish",
    };
  }

  return {
    status: statusData.status === "IN_PROGRESS" ? "IN_PROGRESS" : "IN_QUEUE",
  };
}

export async function finalizeMediaResult(input: {
  idempotencyKey: string;
  mediaId: string;
  resultUrl: string;
}): Promise<void> {
  Context.current().heartbeat({ mediaId: input.mediaId, stage: "finalize" });

  const response = await fetch(`${BACKEND_URL}/internal/workers/media/finalize`, {
    method: "POST",
    headers: internalHeaders(input.idempotencyKey),
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(120_000),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Finalize media failed (${response.status}): ${text.slice(0, 200)}`);
  }
}

export async function refundMediaCredits(input: {
  idempotencyKey: string;
  mediaId: string;
  userId: number;
  cost: number;
  kind: string;
  reason: string;
}): Promise<{ refunded: boolean }> {
  const response = await fetch(`${BACKEND_URL}/internal/workers/media/refund`, {
    method: "POST",
    headers: internalHeaders(input.idempotencyKey),
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Refund media credits failed (${response.status}): ${text.slice(0, 200)}`);
  }

  return (await response.json()) as { refunded: boolean };
}

export async function markMediaFailed(input: {
  mediaId: string;
  error: string;
}): Promise<void> {
  await fetch(`${BACKEND_URL}/internal/workers/media/fail`, {
    method: "POST",
    headers: internalHeaders(`media:fail:${input.mediaId}`),
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => undefined);
}
