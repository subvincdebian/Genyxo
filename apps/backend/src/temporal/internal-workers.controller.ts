import {
  Body,
  Controller,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Logger,
  Param,
  ParseIntPipe,
  Post,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { WorkspaceRecord } from "../chat/workspace/workspace-record.entity";
import { ScheduledService } from "../chat/scheduled/scheduled.service";
import { MediaService } from "../chat/media/media.service";
import { KnowledgeService } from "../chat/knowledge/knowledge.service";
import { WorkerTokenGuard } from "./worker-token.guard";
import { executeScheduledWorkerDelivery } from "./scheduled-worker-execution";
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
    private readonly orchestration: AgentOrchestrationService,
  ) {}

  @Post("scheduled/execute")
  executeScheduledTask(
    @Body() body: unknown,
    @Headers("x-idempotency-key") idempotencyKey: unknown,
  ) {
    return executeScheduledWorkerDelivery(
      this.records,
      this.scheduled,
      body,
      idempotencyKey,
    );
  }

  @Post("media/reserve")
  async reserveMediaCredits(@Body() body: { mediaId: string }) {
    // The price is taken when the job is created; only its record is trusted.
    if (!(await this.media.awaits(String(body?.mediaId ?? ""))))
      throw new HttpException("No such media job", HttpStatus.NOT_FOUND);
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

  @Get("knowledge/:id/file")
  async knowledgeFile(@Param("id", ParseIntPipe) id: number) {
    return new StreamableFile(await this.knowledge.storedFile(id));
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
      from?: number;
      total?: number;
      embeddingsFailed?: boolean;
    },
  ) {
    await this.knowledge.persistIngestedChunks(body);
    return { ok: true };
  }

  @Post("knowledge/fail")
  async failKnowledge(@Body() body: { sourceId: number; error: string }) {
    await this.knowledge.markSourceFailed(
      body.sourceId,
      String(body.error || "Document ingestion failed"),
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
