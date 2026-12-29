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
import {
  AgentDecisionBody,
  ScratchpadBody,
  StartAgentRunBody,
} from "./agent-orchestration.dto";
import type { ExecutionGraphSnapshot } from "./agent-orchestration.types";
import { AI_LIMIT } from "../chat/ai-limits";
import { LimitPerUser } from "../common/limits/user-limit.interceptor";

type AuthRequest = { user: { id: number } };

@ApiTags("Multi-Agent Orchestration")
@ApiBearerAuth("JWT-auth")
@UseGuards(AuthGuard("jwt"))
@Controller("agents/runs")
export class AgentOrchestrationController {
  constructor(private readonly orchestration: AgentOrchestrationService) {}

  @LimitPerUser(AI_LIMIT)
  @Post()
  startRun(@Request() req: AuthRequest, @Body() dto: StartAgentRunBody) {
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
    @Body() body: AgentDecisionBody,
  ) {
    return this.orchestration.submitDecision(req.user.id, runId, body);
  }

  @LimitPerUser({ name: "agent-notes", minute: 30 })
  @Post(":runId/scratchpad")
  patchScratchpad(
    @Request() req: AuthRequest,
    @Param("runId") runId: string,
    @Body() body: ScratchpadBody,
  ) {
    return this.orchestration.patchScratchpad(req.user.id, runId, body);
  }
}
