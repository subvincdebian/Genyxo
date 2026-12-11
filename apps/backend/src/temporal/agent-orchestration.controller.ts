import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Request,
  Sse,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Observable } from "rxjs";
import { AgentOrchestrationService } from "./agent-orchestration.service";
import type {
  ExecutionGraphSnapshot,
  StartAgentRunDto,
} from "./agent-orchestration.types";

type AuthRequest = { user: { id: number } };

@ApiTags("Multi-Agent Orchestration")
@ApiBearerAuth("JWT-auth")
@UseGuards(AuthGuard("jwt"))
@Controller("agents/runs")
export class AgentOrchestrationController {
  constructor(private readonly orchestration: AgentOrchestrationService) {}

  @Post()
  startRun(@Request() req: AuthRequest, @Body() dto: StartAgentRunDto) {
    return this.orchestration.startRun(req.user.id, dto);
  }

  @Get()
  listRuns(@Request() req: AuthRequest) {
    return this.orchestration.listRuns(req.user.id);
  }

  @Get(":runId")
  getRun(@Request() req: AuthRequest, @Param("runId") runId: string) {
    return this.orchestration.getRun(req.user.id, runId);
  }

  @Sse(":runId/stream")
  streamRun(
    @Request() req: AuthRequest,
    @Param("runId") runId: string,
  ): Observable<{ data: ExecutionGraphSnapshot }> {
    return this.orchestration.streamRun(req.user.id, runId);
  }

  @Post(":runId/decision")
  submitDecision(
    @Request() req: AuthRequest,
    @Param("runId") runId: string,
    @Body() body: { toolCallId: string; approved: boolean; reason?: string },
  ) {
    return this.orchestration.submitDecision(req.user.id, runId, body);
  }

  @Post(":runId/scratchpad")
  patchScratchpad(
    @Request() req: AuthRequest,
    @Param("runId") runId: string,
    @Body() body: { key: string; value: string; summary?: string },
  ) {
    return this.orchestration.patchScratchpad(req.user.id, runId, body);
  }
}
