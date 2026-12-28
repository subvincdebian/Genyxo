import path from "path";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { bundleWorkflowCode, Worker, type WorkflowBundleWithSourceMap } from "@temporalio/worker";
import {
  AgentRunWorkflow,
  agentRunStateQuery,
  humanConfirmSignal,
  humanRejectSignal,
} from "./agent-run.workflow";
import { ScheduledTaskWorkflow } from "./scheduled-task.workflow";
import { MediaGenerationWorkflow } from "./media-generation.workflow";
import { DocumentIngestionWorkflow } from "./document-ingestion.workflow";

describe("Temporal Durable Workflows (@temporalio/testing)", () => {
  let testEnv: TestWorkflowEnvironment;
  let workflowBundle: WorkflowBundleWithSourceMap;

  beforeAll(async () => {
    [testEnv, workflowBundle] = await Promise.all([
      TestWorkflowEnvironment.createTimeSkipping(),
      bundleWorkflowCode({ workflowsPath: path.join(__dirname, "index.ts") }),
    ]);
  });

  afterAll(async () => {
    await testEnv?.teardown();
  });

  // -------------------------------------------------------------------------
  // 1. AgentRunWorkflow: multi-step, budget, Human-in-the-Loop Confirm/Reject/TTL
  // -------------------------------------------------------------------------
  it("AgentRunWorkflow pauses for humanConfirm signal and completes idempotently", async () => {
    const executedTools: string[] = [];
    const mockActivities = {
      executeAgentLlmStep: async (input: any) => {
        if (input.step === 1) {
          return {
            done: false,
            tokensUsed: 150,
            toolCalls: [
              {
                id: "tc-1",
                name: "delete_record",
                args: { id: 42 },
                requiresApproval: true,
              },
            ],
          };
        }
        return {
          done: true,
          tokensUsed: 100,
          assistantText: "Record deleted safely.",
        };
      },
      executeAgentTool: async (input: any) => {
        executedTools.push(input.idempotencyKey);
        return {
          toolCallId: input.toolCall.id,
          name: input.toolCall.name,
          output: { ok: true },
        };
      },
      recordAgentRunOutcome: async () => undefined,
    };

    const worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue: "test-agent-confirm",
      workflowBundle,
      activities: mockActivities,
    });

    await worker.runUntil(async () => {
      const handle = await testEnv.client.workflow.start(AgentRunWorkflow, {
        taskQueue: "test-agent-confirm",
        workflowId: "agent-run-confirm-1",
        args: [
          {
            runId: "run-1",
            userId: 7,
            conversationId: 10,
            model: "google/gemini-2.5-flash",
            prompt: "Delete record 42",
            maxSteps: 5,
            maxTokens: 10_000,
            approvalTtlMs: 60_000,
          },
        ],
      });

      // Wait until the first LLM activity finishes and workflow enters awaiting_approval
      let state = await handle.query(agentRunStateQuery);
      for (let i = 0; i < 20 && state.status !== "awaiting_approval"; i++) {
        await new Promise((r) => setTimeout(r, 50));
        state = await handle.query(agentRunStateQuery);
      }
      expect(state.status).toBe("awaiting_approval");
      expect(state.pendingApprovalToolCallId).toBe("tc-1");

      await handle.signal(humanConfirmSignal, {
        toolCallId: "tc-1",
        approved: true,
        decidedBy: 7,
      });

      const result = await handle.result();
      expect(result).toMatchObject({
        runId: "run-1",
        status: "completed",
        stepsExecuted: 2,
        tokensUsed: 250,
        finalText: "Record deleted safely.",
      });
      expect(executedTools).toEqual(["run-1:step:1:tool:tc-1"]);
    });
  });

  it("AgentRunWorkflow handles humanReject signal without executing tool", async () => {
    const executedTools: string[] = [];
    const mockActivities = {
      executeAgentLlmStep: async () => ({
        done: false,
        tokensUsed: 100,
        toolCalls: [
          {
            id: "tc-reject",
            name: "transfer_funds",
            args: { amount: 500 },
            requiresApproval: true,
          },
        ],
      }),
      executeAgentTool: async (input: any) => {
        executedTools.push(input.toolCall.id);
        return { toolCallId: input.toolCall.id, name: input.toolCall.name, output: {} };
      },
      recordAgentRunOutcome: async () => undefined,
    };

    const worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue: "test-agent-reject",
      workflowBundle,
      activities: mockActivities,
    });

    await worker.runUntil(async () => {
      const handle = await testEnv.client.workflow.start(AgentRunWorkflow, {
        taskQueue: "test-agent-reject",
        workflowId: "agent-run-reject-1",
        args: [
          {
            runId: "run-reject",
            userId: 7,
            conversationId: 10,
            model: "google/gemini-2.5-flash",
            prompt: "Transfer 500",
            approvalTtlMs: 60_000,
          },
        ],
      });

      await testEnv.sleep(100);
      await handle.signal(humanRejectSignal, {
        toolCallId: "tc-reject",
        approved: false,
        reason: "User declined transfer",
      });

      const result = await handle.result();
      expect(result.status).toBe("rejected");
      expect(result.finalText).toBe("User declined transfer");
      expect(executedTools).toHaveLength(0);
    });
  });

  it("AgentRunWorkflow times out on approval TTL when no signal arrives", async () => {
    const mockActivities = {
      executeAgentLlmStep: async () => ({
        done: false,
        tokensUsed: 50,
        toolCalls: [
          { id: "tc-ttl", name: "deploy_prod", args: {}, requiresApproval: true },
        ],
      }),
      executeAgentTool: async () => ({
        toolCallId: "tc-ttl",
        name: "deploy_prod",
        output: {},
      }),
      recordAgentRunOutcome: async () => undefined,
    };

    const worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue: "test-agent-ttl",
      workflowBundle,
      activities: mockActivities,
    });

    await worker.runUntil(async () => {
      const result = await testEnv.client.workflow.execute(AgentRunWorkflow, {
        taskQueue: "test-agent-ttl",
        workflowId: "agent-run-ttl-1",
        args: [
          {
            runId: "run-ttl",
            userId: 7,
            conversationId: 10,
            model: "google/gemini-2.5-flash",
            prompt: "Deploy",
            approvalTtlMs: 5_000,
          },
        ],
      });

      expect(result.status).toBe("approval_timeout");
    });
  });

  // -------------------------------------------------------------------------
  // 2. ScheduledTaskWorkflow
  // -------------------------------------------------------------------------
  it("ScheduledTaskWorkflow executes scheduled task activity", async () => {
    const calls: any[] = [];
    const mockActivities = {
      executeScheduledTaskRun: async (input: any) => {
        calls.push(input);
        return { taskId: input.taskId, status: "completed" as const };
      },
    };

    const worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue: "test-scheduled",
      workflowBundle,
      activities: mockActivities,
    });

    await worker.runUntil(async () => {
      const result = await testEnv.client.workflow.execute(
        ScheduledTaskWorkflow,
        {
          taskQueue: "test-scheduled",
          workflowId: "scheduled-task-42",
          args: [
            {
              taskId: 42,
              userId: 1,
              scheduleId: "genyxo-task-42",
              triggeredAt: "2026-12-11T08:00:00.000Z",
            },
          ],
        },
      );

      expect(result).toEqual({ taskId: 42, status: "completed" });
      expect(calls).toHaveLength(1);
    });
  });

  // -------------------------------------------------------------------------
  // 3. MediaGenerationWorkflow (Happy path + Saga Refund Compensation)
  // -------------------------------------------------------------------------
  it("MediaGenerationWorkflow polls until COMPLETED and finalizes without refund", async () => {
    let pollCount = 0;
    const finalized: string[] = [];
    const refunds: string[] = [];

    const mockActivities = {
      reserveMediaCredits: async () => ({ reserved: true }),
      submitMediaJob: async () => ({
        jobId: "fal-1",
        statusUrl: "https://queue.fal.run/s",
        responseUrl: "https://queue.fal.run/r",
      }),
      pollMediaJobStatus: async () => {
        pollCount++;
        if (pollCount < 2) return { status: "IN_PROGRESS" as const };
        return {
          status: "COMPLETED" as const,
          resultUrl: "https://v3.fal.media/video.mp4",
        };
      },
      finalizeMediaResult: async (input: any) => {
        finalized.push(input.resultUrl);
      },
      refundMediaCredits: async (input: any) => {
        refunds.push(input.idempotencyKey);
        return { refunded: true };
      },
      markMediaFailed: async () => undefined,
    };

    const worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue: "test-media-ok",
      workflowBundle,
      activities: mockActivities,
    });

    await worker.runUntil(async () => {
      const result = await testEnv.client.workflow.execute(
        MediaGenerationWorkflow,
        {
          taskQueue: "test-media-ok",
          workflowId: "media-gen-ok-1",
          args: [
            {
              mediaId: "m-1",
              userId: 5,
              kind: "video",
              prompt: "ocean waves",
              model: "fal-ai/veo3.1/fast",
              cost: 400,
              pollIntervalMs: 500,
              deadlineMs: 60_000,
            },
          ],
        },
      );

      expect(result).toEqual({
        mediaId: "m-1",
        status: "ready",
        refunded: false,
      });
      expect(pollCount).toBe(2);
      expect(finalized).toEqual(["https://v3.fal.media/video.mp4"]);
      expect(refunds).toHaveLength(0);
    });
  });

  it("MediaGenerationWorkflow runs Saga credit refund compensation exactly once on failure", async () => {
    const reserveKeys: string[] = [];
    const refundKeys: string[] = [];

    const mockActivities = {
      reserveMediaCredits: async (input: any) => {
        reserveKeys.push(input.idempotencyKey);
        return { reserved: true };
      },
      submitMediaJob: async () => ({
        jobId: "fal-fail",
        statusUrl: "https://queue.fal.run/s",
        responseUrl: "https://queue.fal.run/r",
      }),
      pollMediaJobStatus: async () => ({
        status: "FAILED" as const,
        error: "Provider content policy violation",
      }),
      finalizeMediaResult: async () => undefined,
      refundMediaCredits: async (input: any) => {
        refundKeys.push(input.idempotencyKey);
        return { refunded: true };
      },
      markMediaFailed: async () => undefined,
    };

    const worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue: "test-media-saga",
      workflowBundle,
      activities: mockActivities,
    });

    await worker.runUntil(async () => {
      const result = await testEnv.client.workflow.execute(
        MediaGenerationWorkflow,
        {
          taskQueue: "test-media-saga",
          workflowId: "media-gen-saga-1",
          args: [
            {
              mediaId: "m-fail-1",
              userId: 5,
              kind: "video",
              prompt: "blocked prompt",
              model: "fal-ai/veo3.1/fast",
              cost: 400,
              pollIntervalMs: 500,
              deadlineMs: 60_000,
            },
          ],
        },
      );

      expect(result).toMatchObject({
        mediaId: "m-fail-1",
        status: "failed",
        refunded: true,
        error: "Provider content policy violation",
      });
      expect(reserveKeys).toEqual(["media:reserve:m-fail-1"]);
      expect(refundKeys).toEqual(["media:refund:m-fail-1"]);
    });
  });

  it("MediaGenerationWorkflow refunds a finished video without an address and submits it once", async () => {
    let submitted = 0;
    const refunds: string[] = [];
    const run = async (id: string, submitFails: boolean) => {
      const worker = await Worker.create({
        connection: testEnv.nativeConnection,
        taskQueue: `test-${id}`,
        workflowBundle,
        activities: {
          reserveMediaCredits: async () => ({ reserved: true }),
          submitMediaJob: async () => {
            submitted++;
            if (submitFails) throw new Error("timed out");
            return { jobId: "j", statusUrl: "s", responseUrl: "r" };
          },
          pollMediaJobStatus: async () => ({ status: "COMPLETED" as const }),
          finalizeMediaResult: async () => undefined,
          refundMediaCredits: async (input: any) => {
            refunds.push(input.mediaId);
            return { refunded: true };
          },
          markMediaFailed: async () => undefined,
        },
      });
      return worker.runUntil(() =>
        testEnv.client.workflow.execute(MediaGenerationWorkflow, {
          taskQueue: `test-${id}`,
          workflowId: id,
          args: [
            { mediaId: id, userId: 5, kind: "video", prompt: "sea", model: "x", cost: 400 },
          ],
        }),
      );
    };
    await expect(run("media-no-address", false)).resolves.toMatchObject({
      status: "failed",
      refunded: true,
    });
    await expect(run("media-submit-fails", true)).resolves.toMatchObject({
      status: "failed",
      refunded: true,
    });
    expect(submitted).toBe(2);
    expect(refunds).toEqual(["media-no-address", "media-submit-fails"]);
  });

  // -------------------------------------------------------------------------
  // 4. DocumentIngestionWorkflow
  // -------------------------------------------------------------------------
  it("DocumentIngestionWorkflow hands the document over by its id", async () => {
    const received: any[] = [];
    const mockActivities = {
      ingestDocument: async (input: any) => {
        received.push(input);
        return { pages: 2, chunks: 2, characters: 52, embeddingsGenerated: 2 };
      },
      markDocumentFailed: async () => undefined,
    };

    const worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue: "test-ingestion",
      workflowBundle,
      activities: mockActivities,
    });

    await worker.runUntil(async () => {
      const result = await testEnv.client.workflow.execute(
        DocumentIngestionWorkflow,
        {
          taskQueue: "test-ingestion",
          workflowId: "doc-ingest-99",
          args: [
            {
              sourceId: 99,
              userId: 1,
              projectId: 3,
              kind: "file",
              title: "contract.pdf",
              mimeType: "application/pdf",
            },
          ],
        },
      );

      expect(result).toEqual({
        sourceId: 99,
        status: "ready",
        pages: 2,
        chunks: 2,
        characters: 52,
        embeddingsGenerated: 2,
      });
      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({ sourceId: 99, userId: 1, projectId: 3 });
      expect(received[0]).not.toHaveProperty("fileBase64");
    });
  });

  // -------------------------------------------------------------------------
  // 5. AgentRunWorkflow: Parallel Child Workflows + Computer Use + Scratchpad/Artifacts
  // -------------------------------------------------------------------------
  it("AgentRunWorkflow fans out parallel SubAgentChildWorkflows with shared scratchpad, artifacts, and Computer Use", async () => {
    const syncedSnapshots: number[] = [];
    const mockActivities = {
      executeAgentLlmStep: async (input: any) => {
        // Root orchestrator step 1: fan out 2 parallel sub-agents
        if (!input.nodeId || input.nodeId === "root-orchestrator") {
          if (input.step === 1) {
            return {
              done: false,
              tokensUsed: 180,
              assistantText: "Dispatching browser & coder sub-agents in parallel.",
              spawnSubAgents: [
                {
                  id: "sub-browser",
                  role: "browser",
                  label: "Browser Auditor",
                  prompt: "Inspect pricing page and capture screenshot",
                  computerUseEnabled: true,
                },
                {
                  id: "sub-coder",
                  role: "coder",
                  label: "Sandbox Verifier",
                  prompt: "Generate comparison JSON artifact",
                  computerUseEnabled: false,
                },
              ],
            };
          }
          return {
            done: true,
            tokensUsed: 140,
            assistantText: "Synthesized findings from both parallel sub-agents.",
          };
        }

        // Browser sub-agent executes a Computer Use action + writes scratchpad + artifact
        if (input.nodeId === "sub-browser") {
          if (input.step === 1) {
            return {
              done: false,
              tokensUsed: 120,
              computerUseActions: [
                {
                  id: "cu-nav-1",
                  type: "navigate",
                  url: "https://example.com/pricing",
                },
              ],
              scratchpadWrites: [
                {
                  key: "pricing_tiers",
                  value: "Pro: $20/mo, Team: $45/mo",
                  summary: "Pro $20, Team $45",
                },
              ],
              artifacts: [
                {
                  id: "art-screen-1",
                  name: "pricing-viewport.png",
                  kind: "screenshot",
                  mimeType: "image/png",
                  summary: "Pricing table screenshot (1280x720)",
                  sizeBytes: 42_000,
                  tokenEstimate: 1600,
                },
              ],
            };
          }
          return {
            done: true,
            tokensUsed: 90,
            assistantText: "Captured pricing tiers and screenshot.",
          };
        }

        // Coder sub-agent writes a code artifact and scratchpad entry
        return {
          done: true,
          tokensUsed: 110,
          assistantText: "Generated comparison schema.",
          scratchpadWrites: [
            {
              key: "comparison_schema",
              value: '{"tiers":["Pro","Team"]}',
              summary: "JSON schema for 2 tiers",
            },
          ],
          artifacts: [
            {
              id: "art-code-1",
              name: "comparison.json",
              kind: "data",
              mimeType: "application/json",
              summary: "Structured tier comparison JSON",
              content: '{"tiers":["Pro","Team"]}',
              sizeBytes: 24,
              tokenEstimate: 20,
            },
          ],
        };
      },
      executeAgentTool: async () => ({
        toolCallId: "noop",
        name: "noop",
        output: { ok: true },
      }),
      executeComputerUseAction: async (input: any) => ({
        actionId: input.action.id,
        type: input.action.type,
        ok: true,
        url: input.action.url,
        title: "Pricing — Example",
        summary: "Loaded pricing page with 2 plans",
        screenshotArtifactId: "art-screen-1",
        durationMs: 320,
        tokensSavedBySummary: 950,
        timestamp: new Date().toISOString(),
      }),
      syncExecutionGraphSnapshot: async (snap: any) => {
        syncedSnapshots.push(snap.nodes.length);
      },
      recordAgentRunOutcome: async () => undefined,
    };

    const worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue: "test-multi-agent",
      workflowBundle,
      activities: mockActivities,
    });

    await worker.runUntil(async () => {
      const result = await testEnv.client.workflow.execute(AgentRunWorkflow, {
        taskQueue: "test-multi-agent",
        workflowId: "agent-run-multi-1",
        args: [
          {
            runId: "run-multi-1",
            userId: 7,
            conversationId: 10,
            model: "google/gemini-2.5-flash",
            prompt: "Audit pricing and generate comparison JSON",
            maxSteps: 6,
            maxTokens: 20_000,
            computerUseEnabled: true,
          },
        ],
      });

      expect(result.status).toBe("completed");
      expect(result.subAgentResults).toHaveLength(2);
      expect(result.tokensSaved).toBeGreaterThan(900);
      expect(result.graph?.nodes).toHaveLength(3);
      expect(result.graph?.edges.length).toBeGreaterThanOrEqual(4);
      expect(result.graph?.scratchpad["pricing_tiers"]?.authorNodeId).toBe("sub-browser");
      expect(result.graph?.scratchpad["comparison_schema"]?.authorNodeId).toBe("sub-coder");
      expect(result.graph?.artifacts).toHaveLength(2);
      expect(result.graph?.computerUseCount).toBe(1);
      expect(syncedSnapshots.length).toBeGreaterThan(0);
    });
  });
});
