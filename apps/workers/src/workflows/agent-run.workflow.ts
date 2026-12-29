import {
  condition,
  defineQuery,
  defineSignal,
  executeChild,
  proxyActivities,
  setHandler,
  workflowInfo,
} from "@temporalio/workflow";
import type * as agentActivities from "../activities/agent.activities";
import type {
  AgentNodeStatus,
  AgentRunInput,
  AgentRunOutput,
  AgentToolExecutionResult,
  ArtifactRecord,
  ComputerUseObservation,
  ExecutionGraphEdge,
  ExecutionGraphNode,
  ExecutionGraphSnapshot,
  HumanDecisionPayload,
  ScratchpadEntry,
  ScratchpadPatchPayload,
  SubAgentSpawnSpec,
  SubAgentWorkflowInput,
  SubAgentWorkflowOutput,
} from "../shared/types";

export const humanConfirmSignal = defineSignal<[HumanDecisionPayload]>(
  "humanConfirm",
);
export const humanRejectSignal = defineSignal<[HumanDecisionPayload]>(
  "humanReject",
);
export const scratchpadPatchSignal = defineSignal<[ScratchpadPatchPayload]>(
  "scratchpadPatch",
);

export interface AgentRunState {
  status: AgentNodeStatus;
  stepsExecuted: number;
  tokensUsed: number;
  tokensSaved: number;
  pendingApprovalToolCallId: string | null;
  activeSubAgents: number;
  totalSubAgents: number;
}

export const agentRunStateQuery = defineQuery<AgentRunState>("agentRunState");
export const executionGraphQuery = defineQuery<ExecutionGraphSnapshot>(
  "executionGraph",
);

const activities = proxyActivities<typeof agentActivities>({
  startToCloseTimeout: "2 minutes",
  retry: {
    initialInterval: "2s",
    backoffCoefficient: 2,
    maximumInterval: "30s",
    maximumAttempts: 5,
  },
});

const reports = proxyActivities<typeof agentActivities>({
  startToCloseTimeout: "30 seconds",
  retry: {
    initialInterval: "3s",
    backoffCoefficient: 2,
    maximumInterval: "5 minutes",
    maximumAttempts: 30,
  },
});

/** Deterministic FNV-1a 32-bit hash for Temporal workflow sandbox safety. */
function deterministicHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

function compactSummary(text: string, maxChars = 180): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

function buildCompactScratchpadSlice(
  scratchpad: Record<string, ScratchpadEntry>,
  allowedKeys?: string[],
): {
  slice: Record<string, { summary: string; revision: number }>;
  tokensSaved: number;
} {
  const slice: Record<string, { summary: string; revision: number }> = {};
  let tokensSaved = 0;
  const entries = Object.values(scratchpad);

  for (const entry of entries) {
    if (allowedKeys && allowedKeys.length > 0 && !allowedKeys.includes(entry.key)) {
      tokensSaved += entry.tokenCount;
      continue;
    }
    const summary = entry.summary || compactSummary(entry.value, 220);
    slice[entry.key] = { summary, revision: entry.revision };
    const summaryTokens = estimateTokens(summary);
    if (entry.tokenCount > summaryTokens) {
      tokensSaved += entry.tokenCount - summaryTokens;
    }
  }

  return { slice, tokensSaved };
}

function buildArtifactRefs(
  artifacts: ArtifactRecord[],
  allowedIds?: string[],
): {
  refs: Array<{ id: string; name: string; kind: string; summary: string }>;
  tokensSaved: number;
} {
  const refs: Array<{ id: string; name: string; kind: string; summary: string }> = [];
  let tokensSaved = 0;

  for (const art of artifacts) {
    if (allowedIds && allowedIds.length > 0 && !allowedIds.includes(art.id)) {
      tokensSaved += art.tokenEstimate;
      continue;
    }
    refs.push({
      id: art.id,
      name: art.name,
      kind: art.kind,
      summary: art.summary,
    });
    const refTokens = estimateTokens(`${art.id}:${art.name}:${art.summary}`);
    if (art.tokenEstimate > refTokens) {
      tokensSaved += art.tokenEstimate - refTokens;
    }
  }

  return { refs, tokensSaved };
}

/**
 * Temporal Child Workflow for an isolated parallel Sub-Agent.
 * Runs with its own bounded step/token budget, Computer Use actions,
 * and returns compact scratchpad writes + artifact references to the parent.
 */
export async function SubAgentChildWorkflow(
  input: SubAgentWorkflowInput,
): Promise<SubAgentWorkflowOutput> {
  const maxSteps = Math.max(1, input.maxSteps ?? 6);
  const maxTokens = Math.max(256, input.maxTokens ?? 12_000);

  const toolResults: AgentToolExecutionResult[] = [];
  const computerUseLog: ComputerUseObservation[] = [];
  const scratchpadWrites: ScratchpadEntry[] = [];
  const artifacts: ArtifactRecord[] = [];
  const localScratchpad = { ...input.initialScratchpad };

  let stepsExecuted = 0;
  let tokensUsed = 0;
  let tokensSaved = 0;
  let finalText = "";
  let status: AgentNodeStatus = "running";

  for (let step = 1; step <= maxSteps; step++) {
    if (tokensUsed >= maxTokens) {
      status = "budget_exceeded";
      break;
    }

    const stepIdempotencyKey = `${input.runId}:${input.nodeId}:step:${step}`;
    const stepResult = await activities.executeAgentLlmStep({
      idempotencyKey: stepIdempotencyKey,
      runId: input.runId,
      nodeId: input.nodeId,
      role: input.role,
      userId: input.userId,
      conversationId: input.conversationId,
      model: input.model,
      prompt: input.prompt,
      step,
      previousToolResults: toolResults,
      scratchpadContext: localScratchpad,
      artifactRefs: input.artifactRefs,
      computerUseEnabled: input.computerUseEnabled,
    });

    stepsExecuted = step;
    tokensUsed += Math.max(0, stepResult.tokensUsed || 0);
    tokensSaved += Math.max(0, stepResult.tokensSaved || 0);

    if (stepResult.assistantText) {
      finalText = stepResult.assistantText;
    }

    // Record scratchpad writes produced by this sub-agent
    if (stepResult.scratchpadWrites?.length) {
      for (const write of stepResult.scratchpadWrites) {
        const hash = deterministicHash(write.value);
        const tokenCount = estimateTokens(write.value);
        const summary = write.summary || compactSummary(write.value);
        const entry: ScratchpadEntry = {
          key: write.key,
          value: write.value,
          summary,
          authorNodeId: input.nodeId,
          revision: (localScratchpad[write.key]?.revision ?? 0) + 1,
          contentHash: hash,
          tokenCount,
          updatedAt: new Date().toISOString(),
        };
        scratchpadWrites.push(entry);
        localScratchpad[write.key] = { summary, revision: entry.revision };
      }
    }

    // Record artifacts produced by this sub-agent
    if (stepResult.artifacts?.length) {
      for (const art of stepResult.artifacts) {
        artifacts.push({
          ...art,
          producerNodeId: input.nodeId,
          createdAt: new Date().toISOString(),
        });
      }
    }

    // Execute Computer Use actions if requested
    if (stepResult.computerUseActions?.length && input.computerUseEnabled !== false) {
      for (const action of stepResult.computerUseActions) {
        const obs = await activities.executeComputerUseAction({
          idempotencyKey: `${input.runId}:${input.nodeId}:step:${step}:cu:${action.id}`,
          runId: input.runId,
          nodeId: input.nodeId,
          userId: input.userId,
          action,
        });
        computerUseLog.push(obs);
        tokensSaved += Math.max(0, obs.tokensSavedBySummary || 0);
        toolResults.push({
          toolCallId: action.id,
          name: `computer_use:${action.type}`,
          output: {
            ok: obs.ok,
            url: obs.url,
            title: obs.title,
            summary: obs.summary,
            screenshotArtifactId: obs.screenshotArtifactId,
          },
          error: obs.error,
        });
      }
    }

    // Execute standard tool calls
    if (stepResult.toolCalls?.length) {
      for (const toolCall of stepResult.toolCalls) {
        const toolResult = await activities.executeAgentTool({
          idempotencyKey: `${input.runId}:${input.nodeId}:step:${step}:tool:${toolCall.id}`,
          runId: input.runId,
          nodeId: input.nodeId,
          userId: input.userId,
          conversationId: input.conversationId,
          toolCall,
        });
        toolResults.push(toolResult);
      }
    }

    if (
      stepResult.done ||
      (!stepResult.toolCalls?.length && !stepResult.computerUseActions?.length)
    ) {
      status = "completed";
      break;
    }
  }

  if (status === "running") {
    status = "budget_exceeded";
  }

  return {
    nodeId: input.nodeId,
    role: input.role,
    label: input.label,
    status,
    stepsExecuted,
    tokensUsed,
    tokensSaved,
    finalText,
    toolResults,
    computerUseLog,
    scratchpadWrites,
    artifacts,
  };
}

/**
 * Primary AgentRunWorkflow with:
 * - Parallel Temporal child workflows (SubAgentChildWorkflow)
 * - Shared Scratchpad & Artifact Registry with token-saving compaction
 * - Computer Use execution & observation tracking
 * - Live ExecutionGraphSnapshot query + backend sync for real-time UI
 */
export async function AgentRunWorkflow(
  input: AgentRunInput,
): Promise<AgentRunOutput> {
  const maxSteps = Math.max(1, input.maxSteps ?? 12);
  const maxTokens = Math.max(256, input.maxTokens ?? 32_000);
  const approvalTtlMs = Math.max(1_000, input.approvalTtlMs ?? 15 * 60_000);
  const maxParallelSubAgents = Math.max(1, Math.min(8, input.maxParallelSubAgents ?? 4));

  const wfInfo = workflowInfo();
  const rootNodeId = "root-orchestrator";
  const nowIso = new Date().toISOString();

  const decisions = new Map<string, HumanDecisionPayload>();
  const toolResults: AgentToolExecutionResult[] = [];
  const subAgentResults: SubAgentWorkflowOutput[] = [];

  const rootNode: ExecutionGraphNode = {
    id: rootNodeId,
    parentId: null,
    workflowId: wfInfo.workflowId,
    role: "orchestrator",
    label: "Orchestrator",
    status: "running",
    model: input.model,
    promptSummary: compactSummary(input.prompt, 140),
    stepsExecuted: 0,
    tokensUsed: 0,
    tokenBudget: maxTokens,
    tokensSaved: 0,
    startedAt: nowIso,
    pendingApprovalToolCallId: null,
    computerUseLog: [],
    artifactIds: [],
    scratchpadKeysWritten: [],
  };

  const graph: ExecutionGraphSnapshot = {
    runId: input.runId,
    status: "running",
    rootNodeId,
    nodes: [rootNode],
    edges: [],
    scratchpad: {},
    artifacts: [],
    totalTokensUsed: 0,
    totalTokenBudget: maxTokens,
    tokensSaved: 0,
    computerUseCount: 0,
    updatedAt: nowIso,
  };

  const state: AgentRunState = {
    status: "running",
    stepsExecuted: 0,
    tokensUsed: 0,
    tokensSaved: 0,
    pendingApprovalToolCallId: null,
    activeSubAgents: 0,
    totalSubAgents: 0,
  };

  const upsertScratchpad = (
    key: string,
    value: string,
    authorNodeId: string,
    summary?: string,
  ): boolean => {
    const hash = deterministicHash(value);
    const existing = graph.scratchpad[key];
    const tokenCount = estimateTokens(value);
    // Token optimization: deduplicate identical writes
    if (existing && existing.contentHash === hash) {
      graph.tokensSaved += tokenCount;
      state.tokensSaved = graph.tokensSaved;
      return false;
    }
    const entry: ScratchpadEntry = {
      key,
      value,
      summary: summary || compactSummary(value),
      authorNodeId,
      revision: (existing?.revision ?? 0) + 1,
      contentHash: hash,
      tokenCount,
      updatedAt: new Date().toISOString(),
    };
    graph.scratchpad[key] = entry;
    const authorNode = graph.nodes.find((n) => n.id === authorNodeId);
    if (authorNode && !authorNode.scratchpadKeysWritten.includes(key)) {
      authorNode.scratchpadKeysWritten.push(key);
    }
    return true;
  };

  const syncGraph = async () => {
    graph.updatedAt = new Date().toISOString();
    graph.totalTokensUsed = state.tokensUsed;
    graph.tokensSaved = state.tokensSaved;
    graph.status = state.status;
    try {
      await activities.syncExecutionGraphSnapshot({
        ...graph,
        nodes: graph.nodes.map((n) => ({ ...n })),
        edges: graph.edges.map((e) => ({ ...e })),
        scratchpad: { ...graph.scratchpad },
        artifacts: [...graph.artifacts],
      });
    } catch {
      // Non-fatal: graph sync is best-effort for live UI streaming
    }
  };

  const spawnParallelSubAgents = async (
    specs: SubAgentSpawnSpec[],
    parentStep: number,
  ): Promise<void> => {
    const batches: SubAgentSpawnSpec[][] = [];
    for (let i = 0; i < specs.length; i += maxParallelSubAgents) {
      batches.push(specs.slice(i, i + maxParallelSubAgents));
    }

    for (const batch of batches) {
      // Register child nodes & spawn edges in graph before launching
      for (const spec of batch) {
        const childWfId = `${wfInfo.workflowId}-sub-${spec.id}`;
        const childNode: ExecutionGraphNode = {
          id: spec.id,
          parentId: rootNodeId,
          workflowId: childWfId,
          role: spec.role,
          label: spec.label,
          status: "running",
          model: spec.model || input.model,
          promptSummary: compactSummary(spec.prompt, 120),
          stepsExecuted: 0,
          tokensUsed: 0,
          tokenBudget: spec.maxTokens ?? Math.max(1024, Math.floor(maxTokens / Math.max(2, specs.length))),
          tokensSaved: 0,
          startedAt: new Date().toISOString(),
          computerUseLog: [],
          artifactIds: [],
          scratchpadKeysWritten: [],
        };
        graph.nodes.push(childNode);
        graph.edges.push({
          id: `edge-spawn-${rootNodeId}-${spec.id}`,
          from: rootNodeId,
          to: spec.id,
          kind: "spawn",
          label: spec.role,
        });
      }

      state.activeSubAgents += batch.length;
      state.totalSubAgents += batch.length;
      await syncGraph();

      const results = await Promise.all(
        batch.map(async (spec) => {
          const { slice, tokensSaved: padSaved } = buildCompactScratchpadSlice(
            graph.scratchpad,
            spec.readScratchpadKeys,
          );
          const { refs, tokensSaved: artSaved } = buildArtifactRefs(
            graph.artifacts,
            spec.inputArtifactIds,
          );
          const projectionSaved = padSaved + artSaved;

          const childWfId = `${wfInfo.workflowId}-sub-${spec.id}`;
          const childBudget =
            spec.maxTokens ??
            Math.max(1024, Math.floor(maxTokens / Math.max(2, specs.length)));

          try {
            const out = await executeChild(SubAgentChildWorkflow, {
              workflowId: childWfId,
              args: [
                {
                  runId: input.runId,
                  parentWorkflowId: wfInfo.workflowId,
                  nodeId: spec.id,
                  userId: input.userId,
                  conversationId: input.conversationId,
                  role: spec.role,
                  label: spec.label,
                  model: spec.model || input.model,
                  prompt: spec.prompt,
                  maxSteps: spec.maxSteps ?? 6,
                  maxTokens: childBudget,
                  approvalTtlMs,
                  computerUseEnabled:
                    spec.computerUseEnabled ?? input.computerUseEnabled ?? true,
                  initialScratchpad: slice,
                  artifactRefs: refs,
                },
              ],
            });
            return { out, projectionSaved };
          } catch (err) {
            const errorMsg = err instanceof Error ? err.message : String(err);
            return {
              out: {
                nodeId: spec.id,
                role: spec.role,
                label: spec.label,
                status: "failed" as AgentNodeStatus,
                stepsExecuted: 0,
                tokensUsed: 0,
                tokensSaved: 0,
                finalText: "",
                toolResults: [],
                computerUseLog: [],
                scratchpadWrites: [],
                artifacts: [],
                error: errorMsg,
              },
              projectionSaved,
            };
          }
        }),
      );

      state.activeSubAgents = Math.max(0, state.activeSubAgents - batch.length);

      for (const { out, projectionSaved } of results) {
        subAgentResults.push(out);
        state.tokensUsed += Math.max(0, out.tokensUsed);
        const totalChildSaved = Math.max(0, out.tokensSaved) + projectionSaved;
        state.tokensSaved += totalChildSaved;

        const node = graph.nodes.find((n) => n.id === out.nodeId);
        if (node) {
          node.status = out.status;
          node.stepsExecuted = out.stepsExecuted;
          node.tokensUsed = out.tokensUsed;
          node.tokensSaved = totalChildSaved;
          node.completedAt = new Date().toISOString();
          node.computerUseLog = out.computerUseLog;
          node.outputSummary = compactSummary(out.finalText || out.error || "", 180);
          node.error = out.error;
        }

        graph.computerUseCount += out.computerUseLog.length;

        // Merge child scratchpad writes into shared scratchpad
        for (const sw of out.scratchpadWrites) {
          upsertScratchpad(sw.key, sw.value, out.nodeId, sw.summary);
        }

        // Merge child artifacts into shared artifact registry
        for (const art of out.artifacts) {
          graph.artifacts.push(art);
          if (node) {
            node.artifactIds.push(art.id);
          }
        }

        // Add merge edge back to orchestrator
        graph.edges.push({
          id: `edge-merge-${out.nodeId}-${rootNodeId}-s${parentStep}`,
          from: out.nodeId,
          to: rootNodeId,
          kind: out.artifacts.length > 0 ? "artifact" : "merge",
          label:
            out.artifacts.length > 0
              ? `${out.artifacts.length} artifact${out.artifacts.length > 1 ? "s" : ""}`
              : "result",
        });

        // Feed compact summary back into parent tool results
        toolResults.push({
          toolCallId: `subagent:${out.nodeId}`,
          name: `subagent:${out.role}`,
          output: {
            nodeId: out.nodeId,
            label: out.label,
            status: out.status,
            summary: compactSummary(out.finalText, 300),
            scratchpadKeys: out.scratchpadWrites.map((s) => s.key),
            artifactIds: out.artifacts.map((a) => a.id),
          },
          error: out.error,
        });
      }

      await syncGraph();
    }
  };

  setHandler(humanConfirmSignal, (payload) => {
    decisions.set(payload.toolCallId, { ...payload, approved: true });
  });

  setHandler(humanRejectSignal, (payload) => {
    decisions.set(payload.toolCallId, { ...payload, approved: false });
  });

  setHandler(scratchpadPatchSignal, (payload) => {
    upsertScratchpad(
      payload.key,
      payload.value,
      payload.authorNodeId || "human",
      payload.summary,
    );
  });

  setHandler(agentRunStateQuery, () => ({ ...state }));
  setHandler(executionGraphQuery, () => ({
    ...graph,
    nodes: graph.nodes.map((n) => ({ ...n })),
    edges: graph.edges.map((e) => ({ ...e })),
    scratchpad: { ...graph.scratchpad },
    artifacts: [...graph.artifacts],
  }));

  let finalText = "";

  // Seed initial prompt in shared scratchpad
  upsertScratchpad("mission", input.prompt, rootNodeId, compactSummary(input.prompt, 160));

  // If caller pre-configured parallel sub-agents, fan them out immediately
  if (input.initialSubAgents?.length) {
    await spawnParallelSubAgents(input.initialSubAgents, 0);
  }

  for (let step = 1; step <= maxSteps; step++) {
    if (state.tokensUsed >= maxTokens) {
      state.status = "budget_exceeded";
      rootNode.status = "budget_exceeded";
      rootNode.completedAt = new Date().toISOString();
      await syncGraph();
      await reports.recordAgentRunOutcome({
        runId: input.runId,
        status: state.status,
        stepsExecuted: state.stepsExecuted,
        tokensUsed: state.tokensUsed,
        tokensSaved: state.tokensSaved,
        finalText,
        graph,
      });
      return {
        runId: input.runId,
        status: "budget_exceeded",
        stepsExecuted: state.stepsExecuted,
        tokensUsed: state.tokensUsed,
        tokensSaved: state.tokensSaved,
        finalText,
        toolResults,
        subAgentResults,
        graph,
      };
    }

    const { slice: scratchpadSlice, tokensSaved: padSaved } =
      buildCompactScratchpadSlice(graph.scratchpad);
    const { refs: artifactRefs, tokensSaved: artSaved } = buildArtifactRefs(
      graph.artifacts,
    );
    state.tokensSaved += padSaved + artSaved;
    rootNode.tokensSaved += padSaved + artSaved;

    const stepIdempotencyKey = `${input.runId}:step:${step}`;
    const stepResult = await activities.executeAgentLlmStep({
      idempotencyKey: stepIdempotencyKey,
      runId: input.runId,
      nodeId: rootNodeId,
      role: "orchestrator",
      userId: input.userId,
      conversationId: input.conversationId,
      model: input.model,
      prompt: input.prompt,
      step,
      previousToolResults: toolResults,
      scratchpadContext: scratchpadSlice,
      artifactRefs,
      computerUseEnabled: input.computerUseEnabled,
    });

    state.stepsExecuted = step;
    rootNode.stepsExecuted = step;
    const stepTokens = Math.max(0, stepResult.tokensUsed || 0);
    state.tokensUsed += stepTokens;
    rootNode.tokensUsed += stepTokens;
    if (stepResult.tokensSaved) {
      state.tokensSaved += stepResult.tokensSaved;
      rootNode.tokensSaved += stepResult.tokensSaved;
    }

    if (stepResult.assistantText) {
      finalText = stepResult.assistantText;
      rootNode.outputSummary = compactSummary(finalText, 180);
    }

    if (stepResult.scratchpadWrites?.length) {
      for (const sw of stepResult.scratchpadWrites) {
        upsertScratchpad(sw.key, sw.value, rootNodeId, sw.summary);
      }
    }

    if (stepResult.artifacts?.length) {
      for (const art of stepResult.artifacts) {
        const record: ArtifactRecord = {
          ...art,
          producerNodeId: rootNodeId,
          createdAt: new Date().toISOString(),
        };
        graph.artifacts.push(record);
        rootNode.artifactIds.push(record.id);
      }
    }

    // Parallel sub-agent fan-out requested by the orchestrator LLM
    if (stepResult.spawnSubAgents?.length) {
      await spawnParallelSubAgents(stepResult.spawnSubAgents, step);
    }

    // Direct Computer Use actions on the orchestrator
    if (stepResult.computerUseActions?.length && input.computerUseEnabled !== false) {
      for (const action of stepResult.computerUseActions) {
        const obs = await activities.executeComputerUseAction({
          idempotencyKey: `${input.runId}:step:${step}:cu:${action.id}`,
          runId: input.runId,
          nodeId: rootNodeId,
          userId: input.userId,
          action,
        });
        rootNode.computerUseLog.push(obs);
        graph.computerUseCount += 1;
        state.tokensSaved += Math.max(0, obs.tokensSavedBySummary || 0);
        toolResults.push({
          toolCallId: action.id,
          name: `computer_use:${action.type}`,
          output: {
            ok: obs.ok,
            url: obs.url,
            title: obs.title,
            summary: obs.summary,
            screenshotArtifactId: obs.screenshotArtifactId,
          },
          error: obs.error,
        });
      }
    }

    if (
      stepResult.done ||
      (!stepResult.toolCalls?.length &&
        !stepResult.spawnSubAgents?.length &&
        !stepResult.computerUseActions?.length)
    ) {
      state.status = "completed";
      rootNode.status = "completed";
      rootNode.completedAt = new Date().toISOString();
      await syncGraph();
      await reports.recordAgentRunOutcome({
        runId: input.runId,
        status: "completed",
        stepsExecuted: state.stepsExecuted,
        tokensUsed: state.tokensUsed,
        tokensSaved: state.tokensSaved,
        finalText,
        graph,
      });
      return {
        runId: input.runId,
        status: "completed",
        stepsExecuted: state.stepsExecuted,
        tokensUsed: state.tokensUsed,
        tokensSaved: state.tokensSaved,
        finalText,
        toolResults,
        subAgentResults,
        graph,
      };
    }

    for (const toolCall of stepResult.toolCalls ?? []) {
      if (toolCall.requiresApproval) {
        state.status = "awaiting_approval";
        state.pendingApprovalToolCallId = toolCall.id;
        rootNode.status = "awaiting_approval";
        rootNode.pendingApprovalToolCallId = toolCall.id;
        await syncGraph();

        const decided = await condition(
          () => decisions.has(toolCall.id),
          approvalTtlMs,
        );

        state.pendingApprovalToolCallId = null;
        rootNode.pendingApprovalToolCallId = null;

        if (!decided) {
          state.status = "approval_timeout";
          rootNode.status = "approval_timeout";
          rootNode.completedAt = new Date().toISOString();
          await syncGraph();
          await reports.recordAgentRunOutcome({
            runId: input.runId,
            status: "approval_timeout",
            stepsExecuted: state.stepsExecuted,
            tokensUsed: state.tokensUsed,
            tokensSaved: state.tokensSaved,
            finalText,
            graph,
          });
          return {
            runId: input.runId,
            status: "approval_timeout",
            stepsExecuted: state.stepsExecuted,
            tokensUsed: state.tokensUsed,
            tokensSaved: state.tokensSaved,
            finalText,
            toolResults,
            subAgentResults,
            graph,
          };
        }

        const decision = decisions.get(toolCall.id)!;
        if (!decision.approved) {
          state.status = "rejected";
          rootNode.status = "rejected";
          rootNode.completedAt = new Date().toISOString();
          await syncGraph();
          await reports.recordAgentRunOutcome({
            runId: input.runId,
            status: "rejected",
            stepsExecuted: state.stepsExecuted,
            tokensUsed: state.tokensUsed,
            tokensSaved: state.tokensSaved,
            finalText: decision.reason || finalText,
            graph,
          });
          return {
            runId: input.runId,
            status: "rejected",
            stepsExecuted: state.stepsExecuted,
            tokensUsed: state.tokensUsed,
            tokensSaved: state.tokensSaved,
            finalText: decision.reason || finalText,
            toolResults,
            subAgentResults,
            graph,
          };
        }

        state.status = "running";
        rootNode.status = "running";
        await syncGraph();
      }

      const toolIdempotencyKey = `${input.runId}:step:${step}:tool:${toolCall.id}`;
      const toolResult = await activities.executeAgentTool({
        idempotencyKey: toolIdempotencyKey,
        runId: input.runId,
        nodeId: rootNodeId,
        userId: input.userId,
        conversationId: input.conversationId,
        toolCall,
      });
      toolResults.push(toolResult);
    }

    await syncGraph();
  }

  state.status = "budget_exceeded";
  rootNode.status = "budget_exceeded";
  rootNode.completedAt = new Date().toISOString();
  await syncGraph();
  await reports.recordAgentRunOutcome({
    runId: input.runId,
    status: "budget_exceeded",
    stepsExecuted: state.stepsExecuted,
    tokensUsed: state.tokensUsed,
    tokensSaved: state.tokensSaved,
    finalText,
    graph,
  });
  return {
    runId: input.runId,
    status: "budget_exceeded",
    stepsExecuted: state.stepsExecuted,
    tokensUsed: state.tokensUsed,
    tokensSaved: state.tokensSaved,
    finalText,
    toolResults,
    subAgentResults,
    graph,
  };
}
