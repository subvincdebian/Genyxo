import {
  Body,
  Controller,
  HttpException,
  HttpStatus,
  Logger,
  Post,
  UseGuards,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { WorkspaceRecord } from "../chat/workspace/workspace-record.entity";
import { ScheduledService } from "../chat/scheduled/scheduled.service";
import { MediaService } from "../chat/media/media.service";
import { KnowledgeService } from "../chat/knowledge/knowledge.service";
import { UsersService } from "../users/users.service";
import { WorkerTokenGuard } from "./worker-token.guard";
import { AgentOrchestrationService } from "./agent-orchestration.service";
import type {
  ComputerUseAction,
  ExecutionGraphSnapshot,
} from "./agent-orchestration.types";

@Controller("internal/workers")
@UseGuards(WorkerTokenGuard)
export class InternalWorkersController {
  private readonly logger = new Logger(InternalWorkersController.name);

  constructor(
    @InjectRepository(WorkspaceRecord)
    private readonly records: Repository<WorkspaceRecord>,
    private readonly scheduled: ScheduledService,
    private readonly media: MediaService,
    private readonly knowledge: KnowledgeService,
    private readonly users: UsersService,
    private readonly orchestration: AgentOrchestrationService,
  ) {}

  @Post("scheduled/execute")
  async executeScheduledTask(
    @Body() body: { taskId: number; userId: number; scheduleId: string },
  ) {
    const row = await this.records.findOne({
      where: {
        id: Number(body.taskId),
        userId: Number(body.userId),
        kind: "task",
      },
    });
    if (!row) {
      return {
        taskId: body.taskId,
        status: "skipped",
        error: "Task not found",
      };
    }
    await this.scheduled.run(row, true);
    return { taskId: body.taskId, status: "completed" };
  }

  @Post("media/reserve")
  async reserveMediaCredits(
    @Body()
    body: {
      mediaId: string;
      userId: number;
      cost: number;
      kind: string;
    },
  ) {
    if (body.cost <= 0) return { reserved: true };
    const ok = await this.users.deductCredits(body.userId, body.cost);
    if (!ok) {
      throw new HttpException(
        `Not enough credits for ${body.kind}`,
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    return { reserved: true };
  }

  @Post("media/finalize")
  async finalizeMedia(@Body() body: { mediaId: string; resultUrl: string }) {
    await this.media.finalizeVideo(body.mediaId, body.resultUrl);
    return { ok: true };
  }

  @Post("media/refund")
  async refundMedia(@Body() body: { mediaId: string; reason: string }) {
    await this.media.fail(
      body.mediaId,
      body.reason || "Media generation failed",
    );
    return { refunded: true };
  }

  @Post("media/fail")
  async failMedia(@Body() body: { mediaId: string; error: string }) {
    await this.media.fail(
      body.mediaId,
      body.error || "Media generation failed",
    );
    return { ok: true };
  }

  @Post("knowledge/persist")
  async persistKnowledge(
    @Body()
    body: {
      sourceId: number;
      userId: number;
      projectId: number;
      title: string;
      mimeType: string | null;
      size: number;
      pages: number;
      characters: number;
      chunks: {
        ordinal: number;
        page: number | null;
        heading: string | null;
        text: string;
      }[];
    },
  ) {
    await this.knowledge.persistIngestedChunks(body);
    return { ok: true };
  }

  @Post("knowledge/fail")
  async failKnowledge(@Body() body: { sourceId: number; error: string }) {
    await this.knowledge.markSourceFailed(
      body.sourceId,
      body.error || "Document ingestion failed",
    );
    return { ok: true };
  }

  @Post("agent/computer-use")
  async executeComputerUse(
    @Body()
    body: {
      runId: string;
      nodeId: string;
      userId: number;
      action: ComputerUseAction;
    },
  ) {
    return this.orchestration.executeComputerUseAction(body);
  }

  @Post("agent/graph-sync")
  async syncAgentGraph(@Body() snapshot: ExecutionGraphSnapshot) {
    this.orchestration.syncGraphSnapshot(snapshot);
    return { ok: true };
  }

  @Post("agent/outcome")
  async recordAgentOutcome(
    @Body()
    body: {
      runId: string;
      status: string;
      stepsExecuted: number;
      tokensUsed: number;
      tokensSaved?: number;
      finalText: string;
      graph?: ExecutionGraphSnapshot;
    },
  ) {
    if (body.graph) {
      this.orchestration.syncGraphSnapshot(body.graph);
    }
    this.logger.log(
      `AgentRun ${body.runId} finished: status=${body.status} steps=${body.stepsExecuted} tokens=${body.tokensUsed} saved=${body.tokensSaved ?? 0}`,
    );
    return { ok: true };
  }
}
