import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, randomUUID } from "crypto";
import { Observable, Subject } from "rxjs";
import { map } from "rxjs/operators";
import { TemporalService } from "./temporal.service";
import type {
  ComputerUseAction,
  ComputerUseObservation,
  ExecutionGraphSnapshot,
  ScratchpadEntry,
  StartAgentRunDto,
} from "./agent-orchestration.types";

interface StoredRun {
  userId: number;
  snapshot: ExecutionGraphSnapshot;
  mode: "temporal" | "local";
}

const MAX_STORED_RUNS = 200;
const OWN_RUNS = 5;
const PAD_KEYS = 50;
const PAD_CHARACTERS = 64 * 1024;

function sha256Short(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 12);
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

@Injectable()
export class AgentOrchestrationService implements OnModuleDestroy {
  private readonly logger = new Logger(AgentOrchestrationService.name);
  private readonly runs = new Map<string, StoredRun>();
  private readonly streams = new Map<string, Subject<ExecutionGraphSnapshot>>();

  constructor(
    private readonly temporal: TemporalService,
    private readonly config: ConfigService,
  ) {}

  onModuleDestroy() {
    for (const subject of this.streams.values()) {
      subject.complete();
    }
    this.streams.clear();
  }

  private getOrCreateStream(runId: string): Subject<ExecutionGraphSnapshot> {
    let subject = this.streams.get(runId);
    if (!subject) {
      subject = new Subject<ExecutionGraphSnapshot>();
      this.streams.set(runId, subject);
    }
    return subject;
  }

  private emitSnapshot(runId: string, snapshot: ExecutionGraphSnapshot) {
    const subject = this.streams.get(runId);
    if (subject) {
      subject.next(snapshot);
    }
  }

  private forget(runId: string) {
    this.runs.delete(runId);
    this.streams.get(runId)?.complete();
    this.streams.delete(runId);
  }

  private makeRoom(userId: number) {
    const own = [...this.runs].filter(([, run]) => run.userId === userId);
    for (const [runId] of own.slice(0, Math.max(0, own.length - OWN_RUNS + 1)))
      this.forget(runId);
    if (this.runs.size >= MAX_STORED_RUNS)
      throw new HttpException(
        "Too many agents are working now. Try again later.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
  }

  async startRun(
    userId: number,
    dto: StartAgentRunDto,
  ): Promise<{
    runId: string;
    mode: "temporal" | "local";
    snapshot: ExecutionGraphSnapshot;
  }> {
    const runId = randomUUID().slice(0, 12);
    const model = dto.model || "google/gemini-3.6-flash";
    const maxTokens = Math.max(
      1024,
      Math.min(200_000, dto.maxTokens ?? 32_000),
    );
    const maxSteps = Math.max(1, Math.min(24, dto.maxSteps ?? 12));
    const now = new Date().toISOString();
    const rootNodeId = "root-orchestrator";

    const initialSnapshot: ExecutionGraphSnapshot = {
      runId,
      status: "running",
      rootNodeId,
      nodes: [
        {
          id: rootNodeId,
          parentId: null,
          workflowId: `agent-run-${runId}`,
          role: "orchestrator",
          label: "Orchestrator",
          status: "running",
          model,
          promptSummary: compactSummary(dto.prompt, 140),
          stepsExecuted: 0,
          tokensUsed: 0,
          tokenBudget: maxTokens,
          tokensSaved: 0,
          startedAt: now,
          computerUseLog: [],
          artifactIds: [],
          scratchpadKeysWritten: ["mission"],
        },
      ],
      edges: [],
      scratchpad: {
        mission: {
          key: "mission",
          value: dto.prompt,
          summary: compactSummary(dto.prompt, 160),
          authorNodeId: rootNodeId,
          revision: 1,
          contentHash: sha256Short(dto.prompt),
          tokenCount: estimateTokens(dto.prompt),
          updatedAt: now,
        },
      },
      artifacts: [],
      totalTokensUsed: 0,
      totalTokenBudget: maxTokens,
      tokensSaved: 0,
      computerUseCount: 0,
      updatedAt: now,
    };

    this.makeRoom(userId);
    this.runs.set(runId, {
      userId,
      snapshot: initialSnapshot,
      mode: "temporal",
    });
    try {
      await this.temporal.startAgentRun({
        runId,
        userId,
        conversationId: dto.conversationId ?? 0,
        model,
        prompt: dto.prompt,
        maxSteps,
        maxTokens,
      });
    } catch (err) {
      this.forget(runId);
      this.logger.warn(
        `Agent run ${runId} was not started: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      throw new ServiceUnavailableException(
        "Agent runs are not available on this server",
      );
    }

    return { runId, mode: "temporal", snapshot: initialSnapshot };
  }

  listRuns(userId: number): Array<{
    runId: string;
    status: string;
    promptSummary: string;
    nodeCount: number;
    totalTokensUsed: number;
    tokensSaved: number;
    computerUseCount: number;
    updatedAt: string;
  }> {
    const results: Array<{
      runId: string;
      status: string;
      promptSummary: string;
      nodeCount: number;
      totalTokensUsed: number;
      tokensSaved: number;
      computerUseCount: number;
      updatedAt: string;
    }> = [];

    for (const [runId, entry] of this.runs.entries()) {
      if (entry.userId !== userId) continue;
      const root = entry.snapshot.nodes.find(
        (n) => n.id === entry.snapshot.rootNodeId,
      );
      results.push({
        runId,
        status: entry.snapshot.status,
        promptSummary: root?.promptSummary || "",
        nodeCount: entry.snapshot.nodes.length,
        totalTokensUsed: entry.snapshot.totalTokensUsed,
        tokensSaved: entry.snapshot.tokensSaved,
        computerUseCount: entry.snapshot.computerUseCount,
        updatedAt: entry.snapshot.updatedAt,
      });
    }

    return results.reverse();
  }

  getRun(userId: number, runId: string): ExecutionGraphSnapshot {
    const entry = this.runs.get(runId);
    if (!entry || entry.userId !== userId) {
      throw new NotFoundException(`Agent run ${runId} not found`);
    }
    return entry.snapshot;
  }

  streamRun(
    userId: number,
    runId: string,
  ): Observable<{ data: ExecutionGraphSnapshot }> {
    // Verify ownership first
    const current = this.getRun(userId, runId);
    const subject = this.getOrCreateStream(runId);

    return new Observable<ExecutionGraphSnapshot>((subscriber) => {
      subscriber.next(current);
      const sub = subject.subscribe(subscriber);
      return () => sub.unsubscribe();
    }).pipe(map((snapshot) => ({ data: snapshot })));
  }

  syncGraphSnapshot(snapshot: ExecutionGraphSnapshot): void {
    const existing = this.runs.get(snapshot.runId);
    if (!existing) return;
    existing.snapshot = snapshot;
    this.emitSnapshot(snapshot.runId, snapshot);
  }

  async submitDecision(
    userId: number,
    runId: string,
    payload: { toolCallId: string; approved: boolean; reason?: string },
  ): Promise<{ ok: boolean }> {
    const entry = this.runs.get(runId);
    if (!entry || entry.userId !== userId) {
      throw new NotFoundException(`Agent run ${runId} not found`);
    }

    if (entry.mode === "temporal") {
      await this.temporal.signalAgentDecision(runId, {
        ...payload,
        decidedBy: userId,
      });
    } else {
      const snap = entry.snapshot;
      const pendingNode = snap.nodes.find(
        (n) => n.pendingApprovalToolCallId === payload.toolCallId,
      );
      if (pendingNode) {
        pendingNode.pendingApprovalToolCallId = null;
        pendingNode.status = payload.approved ? "running" : "rejected";
      }
      snap.status = payload.approved ? "running" : "rejected";
      snap.updatedAt = new Date().toISOString();
      this.emitSnapshot(runId, snap);
    }

    return { ok: true };
  }

  async patchScratchpad(
    userId: number,
    runId: string,
    payload: { key: string; value: string; summary?: string },
  ): Promise<ScratchpadEntry> {
    const entry = this.runs.get(runId);
    if (!entry || entry.userId !== userId) {
      throw new NotFoundException(`Agent run ${runId} not found`);
    }

    if (["__proto__", "constructor", "prototype"].includes(payload.key))
      throw new BadRequestException("This note name is not allowed");
    const snap = entry.snapshot;
    const others = Object.values(snap.scratchpad).filter(
      ({ key }) => key !== payload.key,
    );
    if (
      others.length >= PAD_KEYS ||
      others.reduce((size, { value }) => size + value.length, 0) +
        payload.value.length >
        PAD_CHARACTERS
    )
      throw new BadRequestException("The shared notes of this run are full");
    const hash = sha256Short(payload.value);
    const existing = snap.scratchpad[payload.key];
    const tokenCount = estimateTokens(payload.value);

    const updated: ScratchpadEntry = {
      key: payload.key,
      value: payload.value,
      summary: payload.summary || compactSummary(payload.value, 180),
      authorNodeId: "human",
      revision: (existing?.revision ?? 0) + 1,
      contentHash: hash,
      tokenCount,
      updatedAt: new Date().toISOString(),
    };

    if (existing && existing.contentHash === hash) {
      snap.tokensSaved += tokenCount;
    }

    snap.scratchpad[payload.key] = updated;
    snap.updatedAt = updated.updatedAt;
    this.emitSnapshot(runId, snap);

    if (entry.mode === "temporal") {
      try {
        const client = await this.temporal.getClient();
        const handle = client.workflow.getHandle(`agent-run-${runId}`);
        await handle.signal("scratchpadPatch", {
          key: payload.key,
          value: payload.value,
          summary: updated.summary,
          authorNodeId: "human",
        });
      } catch {
        // Non-fatal if workflow already completed
      }
    }

    return updated;
  }

  /**
   * Executes a Computer Use action against apps/browser or apps/sandbox,
   * returning a compact observation that saves tokens compared to raw DOM/base64.
   */
  async executeComputerUseAction(input: {
    runId: string;
    nodeId: string;
    userId: number;
    action: ComputerUseAction;
  }): Promise<ComputerUseObservation> {
    const started = Date.now();
    const browserUrl =
      this.config.get<string>("BROWSER_SERVICE_URL") || "http://localhost:4100";
    const sandboxUrl =
      this.config.get<string>("SANDBOX_SERVICE_URL") || "http://localhost:4200";

    try {
      if (input.action.type === "eval_sandbox") {
        const res = await fetch(`${sandboxUrl}/run`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            language: "python",
            code: input.action.code || "print('ok')",
          }),
          signal: AbortSignal.timeout(20_000),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            stdout?: string;
            stderr?: string;
          };
          const rawOut = `${data.stdout || ""}${data.stderr || ""}`.trim();
          return {
            actionId: input.action.id,
            type: input.action.type,
            ok: true,
            summary: compactSummary(
              rawOut || "Sandbox execution succeeded",
              220,
            ),
            durationMs: Date.now() - started,
            tokensSavedBySummary: Math.max(0, estimateTokens(rawOut) - 40),
            timestamp: new Date().toISOString(),
          };
        }
      } else if (input.action.url) {
        const res = await fetch(`${browserUrl}/navigate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: input.action.url,
            action: input.action.type,
            selector: input.action.selector,
            text: input.action.text,
          }),
          signal: AbortSignal.timeout(20_000),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            title?: string;
            summary?: string;
            rawLength?: number;
          };
          const rawTokens = Math.ceil((data.rawLength ?? 12_000) / 4);
          const summary = compactSummary(
            data.summary ||
              `Completed ${input.action.type} on ${input.action.url}`,
            220,
          );
          return {
            actionId: input.action.id,
            type: input.action.type,
            ok: true,
            url: input.action.url,
            title: data.title || input.action.url,
            summary,
            x: input.action.x,
            y: input.action.y,
            durationMs: Date.now() - started,
            tokensSavedBySummary: Math.max(
              0,
              rawTokens - estimateTokens(summary),
            ),
            timestamp: new Date().toISOString(),
          };
        }
      }
    } catch {
      this.logger.warn(`Agent action ${input.action.type} did not finish`);
    }

    return {
      actionId: input.action.id,
      type: input.action.type,
      ok: false,
      url: input.action.url,
      title: input.action.target,
      summary: "The action was not carried out",
      durationMs: Date.now() - started,
      tokensSavedBySummary: 0,
      timestamp: new Date().toISOString(),
    };
  }
}
