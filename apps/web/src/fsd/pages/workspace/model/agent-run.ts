export type AgentStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "completed"
  | "budget_exceeded"
  | "rejected"
  | "approval_timeout"
  | "failed"
  | "cancelled";

export interface AgentStep {
  readonly actionId: string;
  readonly summary: string;
  readonly title?: string;
  readonly url?: string;
  readonly ok: boolean;
}

export interface AgentNode {
  readonly id: string;
  readonly role: string;
  readonly label: string;
  readonly status: AgentStatus;
  readonly promptSummary: string;
  readonly outputSummary?: string;
  readonly error?: string;
  readonly pendingApprovalToolCallId?: string | null;
  readonly computerUseLog: readonly AgentStep[];
}

export interface AgentNote {
  readonly key: string;
  readonly value: string;
}

export interface AgentResult {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly content?: string;
  readonly producerNodeId: string;
}

export interface AgentRun {
  readonly runId: string;
  readonly status: AgentStatus;
  readonly rootNodeId: string;
  readonly nodes: readonly AgentNode[];
  readonly scratchpad: Readonly<Record<string, AgentNote>>;
  readonly artifacts: readonly AgentResult[];
}

export interface AgentTask {
  readonly prompt: string;
  readonly model: string;
  readonly helpers: number;
  readonly browser: boolean;
}

export const AGENT_MODELS = [
  { id: "google/gemini-3.6-flash", name: "Gemini 3.6 Flash" },
  { id: "google/gemini-3.8-flash", name: "Gemini 3.8 Flash" },
  { id: "anthropic/claude-sonnet-5.6", name: "Claude Sonnet 5.6" },
] as const;

const ACTIVE: readonly AgentStatus[] = ["queued", "running", "awaiting_approval"];
export const isActive = (status: AgentStatus) => ACTIVE.includes(status);

const isRun = (value: unknown): value is AgentRun =>
  typeof value === "object" &&
  value !== null &&
  "runId" in value &&
  "nodes" in value &&
  Array.isArray(value.nodes) &&
  "artifacts" in value &&
  Array.isArray(value.artifacts) &&
  "scratchpad" in value &&
  typeof value.scratchpad === "object" &&
  value.scratchpad !== null;

async function post(path: string, body: object): Promise<unknown> {
  const token = localStorage.getItem("authToken");
  const response = await fetch(`/api/agents/runs${path}`, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json().catch(() => null);
}

export async function startAgentRun(task: AgentTask): Promise<AgentRun> {
  const several = task.helpers > 0;
  const data = await post("", {
    prompt: task.prompt,
    model: task.model,
    maxSteps: 10,
    maxTokens: 32_000,
    orchestrationEnabled: several,
    subAgentsEnabled: several,
    maxParallelSubAgents: Math.max(1, task.helpers),
    computerUseEnabled: task.browser,
  });
  const run =
    typeof data === "object" && data !== null && "snapshot" in data
      ? data.snapshot
      : null;
  if (!isRun(run)) throw new Error("Invalid agent run");
  return run;
}

export const decideAgentStep = (runId: string, toolCallId: string, approved: boolean) =>
  post(`/${encodeURIComponent(runId)}/decision`, { toolCallId, approved });

export const addAgentNote = (runId: string, note: AgentNote) =>
  post(`/${encodeURIComponent(runId)}/scratchpad`, note);

export function followAgentRun(
  runId: string,
  onChange: (run: AgentRun) => void,
  onLost: () => void,
) {
  const source = new EventSource(`/api/agents/runs/${encodeURIComponent(runId)}/stream`, {
    withCredentials: true,
  });
  source.onmessage = (event: MessageEvent<string>) => {
    try {
      const next: unknown = JSON.parse(event.data);
      if (!isRun(next)) return;
      onChange(next);
      if (!isActive(next.status)) source.close();
    } catch {
      return;
    }
  };
  source.onerror = () => {
    if (source.readyState === EventSource.CLOSED) onLost();
  };
  return () => source.close();
}
