import path from "path";
import {
  bundleWorkflowCode,
  Worker,
  type WorkflowBundleWithSourceMap,
} from "@temporalio/worker";

const text = (value: string) => Buffer.from(value).toString("base64");
const payload = (value: unknown) => ({
  metadata: { encoding: text("json/plain") },
  data: text(JSON.stringify(value)),
});

function recorded(
  workflow: string,
  input: unknown,
  steps: { activity: string; result?: unknown }[],
  output: unknown,
) {
  const events: Record<string, unknown>[] = [];
  const add = (type: string, key: string, attributes: object) => {
    events.push({
      eventId: String(events.length + 1),
      eventTime: new Date(1_790_000_000_000 + events.length * 1000).toISOString(),
      eventType: `EVENT_TYPE_${type}`,
      [`${key}EventAttributes`]: attributes,
    });
    return String(events.length);
  };
  const task = () => {
    const scheduledEventId = add("WORKFLOW_TASK_SCHEDULED", "workflowTaskScheduled", {
      taskQueue: { name: "replay" },
      startToCloseTimeout: "10s",
      attempt: 1,
    });
    const startedEventId = add("WORKFLOW_TASK_STARTED", "workflowTaskStarted", { scheduledEventId });
    return add("WORKFLOW_TASK_COMPLETED", "workflowTaskCompleted", { scheduledEventId, startedEventId });
  };
  add("WORKFLOW_EXECUTION_STARTED", "workflowExecutionStarted", {
    workflowType: { name: workflow },
    taskQueue: { name: "replay" },
    input: { payloads: [payload(input)] },
    workflowTaskTimeout: "10s",
    originalExecutionRunId: "run",
    firstExecutionRunId: "run",
    attempt: 1,
  });
  let completed = task();
  steps.forEach((step, index) => {
    const scheduledEventId = add("ACTIVITY_TASK_SCHEDULED", "activityTaskScheduled", {
      activityId: String(index + 1),
      activityType: { name: step.activity },
      taskQueue: { name: "replay" },
      workflowTaskCompletedEventId: completed,
    });
    const startedEventId = add("ACTIVITY_TASK_STARTED", "activityTaskStarted", { scheduledEventId, attempt: 1 });
    add("ACTIVITY_TASK_COMPLETED", "activityTaskCompleted", {
      scheduledEventId,
      startedEventId,
      ...(step.result === undefined ? {} : { result: { payloads: [payload(step.result)] } }),
    });
    completed = task();
  });
  add("WORKFLOW_EXECUTION_COMPLETED", "workflowExecutionCompleted", {
    result: { payloads: [payload(output)] },
    workflowTaskCompletedEventId: completed,
  });
  return { events };
}

describe("Histories recorded before a change", () => {
  let workflowBundle: WorkflowBundleWithSourceMap;

  beforeAll(async () => {
    workflowBundle = await bundleWorkflowCode({
      workflowsPath: path.join(__dirname, "index.ts"),
    });
  });

  const replay = (history: object) =>
    Worker.runReplayHistory({ workflowBundle }, history);

  it("replays a document that travelled inside the workflow", async () => {
    await replay(
      recorded(
        "DocumentIngestionWorkflow",
        { sourceId: 1, userId: 1, projectId: 1, kind: "file", title: "a.txt", fileBase64: text("text") },
        [
          {
            activity: "extractDocumentPages",
            result: { title: "a.txt", pages: ["text"], paged: false, mimeType: "text/plain", size: 4, characters: 4 },
          },
          { activity: "chunkAndEmbedDocument", result: { chunks: [], embeddingsGenerated: 0 } },
          { activity: "persistDocumentChunks" },
        ],
        { sourceId: 1, status: "ready", pages: 0, chunks: 0, characters: 4, embeddingsGenerated: 0 },
      ),
    );
  });

  it("replays a finished video that had no address", async () => {
    await replay(
      recorded(
        "MediaGenerationWorkflow",
        { mediaId: "m", userId: 1, kind: "video", prompt: "p", model: "x", cost: 1, statusUrl: "s", responseUrl: "r" },
        [
          { activity: "reserveMediaCredits", result: { reserved: true } },
          { activity: "pollMediaJobStatus", result: { status: "COMPLETED" } },
          { activity: "finalizeMediaResult" },
        ],
        { mediaId: "m", status: "ready", refunded: false },
      ),
    );
  });

  it("notices a history the code can no longer follow", async () => {
    await expect(
      replay(
        recorded(
          "DocumentIngestionWorkflow",
          { sourceId: 1, userId: 1, projectId: 1, kind: "file", title: "a.txt" },
          [{ activity: "somethingElse" }],
          {},
        ),
      ),
    ).rejects.toThrow();
  });
});
