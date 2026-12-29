export const TEMPORAL_TASK_QUEUE =
  process.env.TEMPORAL_TASK_QUEUE || "genyxo-main";

// ---------------------------------------------------------------------------
// 1. AgentRunWorkflow
// ---------------------------------------------------------------------------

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
  /** Scratchpad keys this sub-agent should read (token optimization: scoped context). */
  readScratchpadKeys?: string[];
  /** Artifact IDs passed by reference (1-line summary only, not raw bytes). */
  inputArtifactIds?: string[];
  /** Optional Computer Use actions to execute. */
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

export interface AgentToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  requiresApproval?: boolean;
}

export interface AgentStepResult {
  done: boolean;
  assistantText?: string;
  toolCalls?: AgentToolCall[];
  /** Parallel sub-agents to fan out as Temporal child workflows. */
  spawnSubAgents?: SubAgentSpawnSpec[];
  /** Computer Use actions to run in browser/sandbox. */
  computerUseActions?: ComputerUseAction[];
  /** Key-value updates to write to the shared scratchpad. */
  scratchpadWrites?: Array<{ key: string; value: string; summary?: string }>;
  /** Artifacts produced during this step. */
  artifacts?: Array<Omit<ArtifactRecord, "producerNodeId" | "createdAt">>;
  tokensUsed: number;
  tokensSaved?: number;
}

export interface AgentToolExecutionResult {
  toolCallId: string;
  name: string;
  output: unknown;
  error?: string;
}

export interface AgentRunInput {
  runId: string;
  userId: number;
  conversationId: number;
  model: string;
  prompt: string;
  maxSteps?: number;
  maxTokens?: number;
  approvalTtlMs?: number;
  /** Optional pre-configured parallel sub-agent specs for fan-out. */
  initialSubAgents?: SubAgentSpawnSpec[];
  /** Max concurrent child workflows (default 4). */
  maxParallelSubAgents?: number;
  /** Enable Computer Use capabilities (browser/sandbox). */
  computerUseEnabled?: boolean;
}

export interface SubAgentWorkflowInput {
  runId: string;
  parentWorkflowId: string;
  nodeId: string;
  userId: number;
  conversationId: number;
  role: SubAgentRole;
  label: string;
  model: string;
  prompt: string;
  maxSteps?: number;
  maxTokens?: number;
  approvalTtlMs?: number;
  computerUseEnabled?: boolean;
  /** Compact, token-optimized scratchpad slice passed to the child. */
  initialScratchpad: Record<string, { summary: string; revision: number }>;
  /** Artifact references (ID + summary only, never raw base64). */
  artifactRefs: Array<{ id: string; name: string; kind: string; summary: string }>;
}

export interface SubAgentWorkflowOutput {
  nodeId: string;
  role: SubAgentRole;
  label: string;
  status: AgentNodeStatus;
  stepsExecuted: number;
  tokensUsed: number;
  tokensSaved: number;
  finalText: string;
  toolResults: AgentToolExecutionResult[];
  computerUseLog: ComputerUseObservation[];
  scratchpadWrites: ScratchpadEntry[];
  artifacts: ArtifactRecord[];
  error?: string;
}

export interface AgentRunOutput {
  runId: string;
  status: "completed" | "budget_exceeded" | "rejected" | "approval_timeout" | "failed";
  stepsExecuted: number;
  tokensUsed: number;
  tokensSaved?: number;
  finalText: string;
  toolResults: AgentToolExecutionResult[];
  subAgentResults?: SubAgentWorkflowOutput[];
  graph?: ExecutionGraphSnapshot;
}

export interface HumanDecisionPayload {
  toolCallId: string;
  approved: boolean;
  reason?: string;
  decidedBy?: number;
}

export interface ScratchpadPatchPayload {
  key: string;
  value: string;
  summary?: string;
  authorNodeId: string;
}

// ---------------------------------------------------------------------------
// 2. ScheduledTaskWorkflow
// ---------------------------------------------------------------------------

export interface ScheduledTaskInput {
  taskId: number;
  userId: number;
  scheduleId: string;
  triggeredAt?: string;
  /** Omitted for automatic and legacy workflows. */
  triggerMode?: "manual";
}

export interface ScheduledTaskOutput {
  taskId: number;
  status: "completed" | "skipped" | "failed";
  error?: string;
}

// ---------------------------------------------------------------------------
// 3. MediaGenerationWorkflow (Saga)
// ---------------------------------------------------------------------------

export interface MediaGenerationInput {
  mediaId: string;
  userId: number;
  conversationId?: number | null;
  kind: "video" | "image" | "music";
  prompt: string;
  model: string;
  aspectRatio?: string;
  cost: number;
  pollIntervalMs?: number;
  deadlineMs?: number;
  /** Optional pre-submitted Fal URLs when job was submitted by API before workflow handoff. */
  jobId?: string;
  statusUrl?: string;
  responseUrl?: string;
}

export interface MediaGenerationOutput {
  mediaId: string;
  status: "ready" | "failed";
  refunded: boolean;
  error?: string;
}

// ---------------------------------------------------------------------------
// 4. DocumentIngestionWorkflow
// ---------------------------------------------------------------------------

export interface DocumentIngestionInput {
  sourceId: number;
  userId: number;
  projectId: number;
  kind: "file" | "url" | "gdrive" | "notion";
  title: string;
  mimeType?: string | null;
  /** Base64 payload sent by older backends; the file is read by sourceId when it is absent. */
  fileBase64?: string;
  url?: string | null;
  externalId?: string | null;
  maxCharacters?: number;
  maxMemoryMb?: number;
}

export interface DocumentIngestionOutput {
  sourceId: number;
  status: "ready" | "failed";
  pages: number;
  chunks: number;
  characters: number;
  embeddingsGenerated: number;
  embeddingsFailed?: boolean;
  error?: string;
}

export type IngestedDocument = Pick<
  DocumentIngestionOutput,
  | "pages"
  | "chunks"
  | "characters"
  | "embeddingsGenerated"
  | "embeddingsFailed"
>;
