export type SubAgentRole =
  | "orchestrator"
  | "researcher"
  | "browser"
  | "coder"
  | "analyst"
  | "reviewer"
  | "custom";

export type AgentNodeStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "completed"
  | "budget_exceeded"
  | "rejected"
  | "approval_timeout"
  | "failed"
  | "cancelled";

export type ComputerUseActionType =
  | "navigate"
  | "click"
  | "type"
  | "scroll"
  | "screenshot"
  | "extract"
  | "wait"
  | "eval_sandbox";

export interface ComputerUseAction {
  id: string;
  type: ComputerUseActionType;
  target?: string;
  url?: string;
  text?: string;
  x?: number;
  y?: number;
  selector?: string;
  code?: string;
  requiresApproval?: boolean;
}

export interface ComputerUseObservation {
  actionId: string;
  type: ComputerUseActionType;
  ok: boolean;
  url?: string;
  title?: string;
  summary: string;
  screenshotArtifactId?: string;
  screenshotDataUrl?: string;
  x?: number;
  y?: number;
  durationMs: number;
  tokensSavedBySummary?: number;
  timestamp: string;
  error?: string;
}

export interface ScratchpadEntry {
  key: string;
  value: string;
  summary?: string;
  authorNodeId: string;
  revision: number;
  contentHash: string;
  tokenCount: number;
  updatedAt: string;
}

export interface ArtifactRecord {
  id: string;
  name: string;
  kind: "screenshot" | "code" | "document" | "data" | "dom_snapshot" | "log";
  mimeType: string;
  summary: string;
  content?: string;
  url?: string;
  producerNodeId: string;
  sizeBytes: number;
  tokenEstimate: number;
  createdAt: string;
}

export interface SubAgentSpawnSpec {
  id: string;
  role: SubAgentRole;
  label: string;
  prompt: string;
  model?: string;
  maxSteps?: number;
  maxTokens?: number;
  readScratchpadKeys?: string[];
  inputArtifactIds?: string[];
  computerUseEnabled?: boolean;
}

export interface ExecutionGraphNode {
  id: string;
  parentId: string | null;
  workflowId: string;
  role: SubAgentRole;
  label: string;
  status: AgentNodeStatus;
  model: string;
  promptSummary: string;
  stepsExecuted: number;
  tokensUsed: number;
  tokenBudget: number;
  tokensSaved: number;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  pendingApprovalToolCallId?: string | null;
  computerUseLog: ComputerUseObservation[];
  artifactIds: string[];
  scratchpadKeysWritten: string[];
  outputSummary?: string;
  error?: string;
}

export interface ExecutionGraphEdge {
  id: string;
  from: string;
  to: string;
  kind: "spawn" | "data" | "artifact" | "merge";
  label?: string;
}

export interface ExecutionGraphSnapshot {
  runId: string;
  status: AgentNodeStatus;
  rootNodeId: string;
  nodes: ExecutionGraphNode[];
  edges: ExecutionGraphEdge[];
  scratchpad: Record<string, ScratchpadEntry>;
  artifacts: ArtifactRecord[];
  totalTokensUsed: number;
  totalTokenBudget: number;
  tokensSaved: number;
  computerUseCount: number;
  updatedAt: string;
}

export interface StartAgentRunDto {
  prompt: string;
  model?: string;
  conversationId?: number;
  maxSteps?: number;
  maxTokens?: number;
  maxParallelSubAgents?: number;
  computerUseEnabled?: boolean;
  /** When false, runs a lean single-agent loop with 1x token cost (no child workflows). */
  orchestrationEnabled?: boolean;
  /** Explicit toggle for parallel sub-agent fan-out. */
  subAgentsEnabled?: boolean;
  initialSubAgents?: SubAgentSpawnSpec[];
}
