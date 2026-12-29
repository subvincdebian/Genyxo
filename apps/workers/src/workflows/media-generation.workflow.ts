import { patched, proxyActivities, sleep } from "@temporalio/workflow";
import type * as mediaActivities from "../activities/media.activities";
import type {
  MediaGenerationInput,
  MediaGenerationOutput,
} from "../shared/types";

const activities = proxyActivities<typeof mediaActivities>({
  startToCloseTimeout: "3 minutes",
  heartbeatTimeout: "45 seconds",
  retry: {
    initialInterval: "3s",
    backoffCoefficient: 2,
    maximumInterval: "30s",
    maximumAttempts: 5,
    nonRetryableErrorTypes: ["InsufficientCreditsError", "MediaProviderFatalError"],
  },
});

const reports = proxyActivities<typeof mediaActivities>({
  startToCloseTimeout: "30 seconds",
  retry: {
    initialInterval: "3s",
    backoffCoefficient: 2,
    maximumInterval: "5 minutes",
    maximumAttempts: 30,
  },
});

const submission = proxyActivities<typeof mediaActivities>({
  startToCloseTimeout: "1 minute",
  retry: { maximumAttempts: 1 },
});

/**
 * Durable Media Generation Workflow with Saga compensation.
 * - Reserves credits idempotently (keyed by mediaId) so SIGKILL/retries never double-charge.
 * - Polls external provider (e.g. Fal.ai) durably via Temporal timers.
 * - On any failure or deadline expiration, runs idempotent refund compensation once.
 */
export async function MediaGenerationWorkflow(
  input: MediaGenerationInput,
): Promise<MediaGenerationOutput> {
  const pollIntervalMs = Math.max(100, input.pollIntervalMs ?? 8_000);
  const deadlineMs = Math.max(1_000, input.deadlineMs ?? 12 * 60_000);
  const startedAt = Date.now();

  let creditsReserved = false;

  try {
    if (input.cost > 0) {
      const reserved = await activities.reserveMediaCredits({
        idempotencyKey: `media:reserve:${input.mediaId}`,
        mediaId: input.mediaId,
        userId: input.userId,
        cost: input.cost,
        kind: input.kind,
        model: input.model,
      });
      creditsReserved = reserved.reserved;
    }

    let statusUrl = input.statusUrl;
    let responseUrl = input.responseUrl;

    if (!statusUrl || !responseUrl) {
      const submitted = await submission.submitMediaJob({
        idempotencyKey: `media:submit:${input.mediaId}`,
        mediaId: input.mediaId,
        model: input.model,
        prompt: input.prompt,
        aspectRatio: input.aspectRatio,
      });
      statusUrl = submitted.statusUrl;
      responseUrl = submitted.responseUrl;
    }

    while (true) {
      if (Date.now() - startedAt > deadlineMs) {
        throw new Error("Video generation timed out");
      }

      const poll = await activities.pollMediaJobStatus({
        mediaId: input.mediaId,
        statusUrl,
        responseUrl,
      });

      if (poll.status === "COMPLETED") {
        if (!poll.resultUrl && patched("media-address-required"))
          throw new Error("The provider returned no video");
        await activities.finalizeMediaResult({
          idempotencyKey: `media:finalize:${input.mediaId}`,
          mediaId: input.mediaId,
          resultUrl: poll.resultUrl || "",
        });
        return {
          mediaId: input.mediaId,
          status: "ready",
          refunded: false,
        };
      }

      if (poll.status === "FAILED") {
        throw new Error(poll.error || "Media provider job failed");
      }

      await sleep(pollIntervalMs);
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Media generation failed";
    let refunded = false;

    if (creditsReserved && input.cost > 0) {
      const refund = await reports.refundMediaCredits({
        idempotencyKey: `media:refund:${input.mediaId}`,
        mediaId: input.mediaId,
        userId: input.userId,
        cost: input.cost,
        kind: input.kind,
        reason: message,
      });
      refunded = refund.refunded;
    } else {
      await reports.markMediaFailed({
        mediaId: input.mediaId,
        error: message,
      });
    }

    return {
      mediaId: input.mediaId,
      status: "failed",
      refunded,
      error: message,
    };
  }
}
