import { Global, Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { TemporalService } from "./temporal.service";
import { AgentOrchestrationService } from "./agent-orchestration.service";
import { AgentOrchestrationController } from "./agent-orchestration.controller";

@Global()
@Module({
  imports: [ConfigModule],
  controllers: [AgentOrchestrationController],
  providers: [TemporalService, AgentOrchestrationService],
  exports: [TemporalService, AgentOrchestrationService],
})
export class TemporalModule {}
