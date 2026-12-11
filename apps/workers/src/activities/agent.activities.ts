import { Context } from "@temporalio/activity";
import type {
  AgentStepResult,
  AgentToolCall,
  AgentToolExecutionResult,
  ComputerUseAction,
  ComputerUseObservation,
  ExecutionGraphSnapshot,
  SubAgentRole,
} from "../shared/types";

const BACKEND_URL = process.env.BACKEND_INTERNAL_URL || "http://localhost:3000";
const INTERNAL_TOKEN = process.env.INTERNAL_WORKER_TOKEN || "";

function internalHeaders(idempotencyKey?: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    ...(INTERNAL_TOKEN ? { "x-worker-token": INTERNAL_TOKEN } : {}),
    ...(idempotencyKey ? { "x-idempotency-key": idempotencyKey } : {}),
  };
}

export async function executeAgentLlmStep(input: {
  idempotencyKey: string;
  runId: string;
  nodeId?: string;
  role?: SubAgentRole;
  userId: number;
  conversationId: number;
  model: string;
  prompt: string;
  step: number;
  previousToolResults: AgentToolExecutionResult[];
  scratchpadContext?: Record<string, { summary: string; revision: number }>;
  artifactRefs?: Array<{ id: string; name: string; kind: string; summary: string }>;
  computerUseEnabled?: boolean;
}): Promise<AgentStepResult> {
  Context.current().heartbeat({
    stage: "llm-step",
    step: input.step,
    nodeId: input.nodeId || "root",
  });

  const response = await fetch(`${BACKEND_URL}/internal/workers/agent/step`, {
    method: "POST",
    headers: internalHeaders(input.idempotencyKey),
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(90_000),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `Agent LLM step failed (${response.status}): ${text.slice(0, 200)}`,
    );
  }

  return (await response.json()) as AgentStepResult;
}

export async function executeAgentTool(input: {
  idempotencyKey: string;
  runId: string;
  nodeId?: string;
  userId: number;
  conversationId: number;
  toolCall: AgentToolCall;
}): Promise<AgentToolExecutionResult> {
  Context.current().heartbeat({
    stage: "tool",
    tool: input.toolCall.name,
    nodeId: input.nodeId || "root",
  });

  const response = await fetch(`${BACKEND_URL}/internal/workers/agent/tool`, {
    method: "POST",
    headers: internalHeaders(input.idempotencyKey),
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(90_000),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `Agent tool ${input.toolCall.name} failed (${response.status}): ${text.slice(0, 200)}`,
    );
  }

  return (await response.json()) as AgentToolExecutionResult;
}

export async function executeComputerUseAction(input: {
  idempotencyKey: string;
  runId: string;
  nodeId: string;
  userId: number;
  action: ComputerUseAction;
}): Promise<ComputerUseObservation> {
  Context.current().heartbeat({
    stage: "computer-use",
    actionType: input.action.type,
    nodeId: input.nodeId,
  });

  const response = await fetch(
    `${BACKEND_URL}/internal/workers/agent/computer-use`,
    {
      method: "POST",
      headers: internalHeaders(input.idempotencyKey),
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(90_000),
    },
  );

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `Computer Use action ${input.action.type} failed (${response.status}): ${text.slice(0, 200)}`,
    );
  }

  return (await response.json()) as ComputerUseObservation;
}

export async function syncExecutionGraphSnapshot(
  snapshot: ExecutionGraphSnapshot,
): Promise<void> {
  await fetch(`${BACKEND_URL}/internal/workers/agent/graph-sync`, {
    method: "POST",
    headers: internalHeaders(`graph:${snapshot.runId}:${snapshot.updatedAt}`),
    body: JSON.stringify(snapshot),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
}

export async function recordAgentRunOutcome(input: {
  runId: string;
  status: string;
  stepsExecuted: number;
  tokensUsed: number;
  tokensSaved?: number;
  finalText: string;
  graph?: ExecutionGraphSnapshot;
}): Promise<void> {
  await fetch(`${BACKEND_URL}/internal/workers/agent/outcome`, {
    method: "POST",
    headers: internalHeaders(`outcome:${input.runId}`),
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => undefined);
}
