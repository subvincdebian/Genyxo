process.env.OPENAPI_GENERATE = "true";
process.env.NODE_ENV = "test";

import { Test } from "@nestjs/testing";
import {
  FastifyAdapter,
  NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { AccountDataController } from "../src/account-data/account-data.controller";
import { AnalyticsController } from "../src/analytics/analytics.controller";
import { AuditController } from "../src/audit/audit.controller";
import { AuthController } from "../src/auth/auth.controller";
import { BillingController } from "../src/billing/billing.controller";
import { ArtifactsController } from "../src/chat/artifacts/artifacts.controller";
import { CanvasController } from "../src/chat/canvas/canvas.controller";
import { ChatController } from "../src/chat/chat.controller";
import { KnowledgeController } from "../src/chat/knowledge/knowledge.controller";
import { MapsController } from "../src/chat/maps/maps.controller";
import { MediaController } from "../src/chat/media/media.controller";
import { RemoteController } from "../src/chat/remote/remote.controller";
import { ShareController } from "../src/chat/share/share.controller";
import { VoiceController } from "../src/chat/voice/voice.controller";
import { WorkspaceController } from "../src/chat/workspace/workspace.controller";
import { HealthController } from "../src/health/health.controller";
import { IntegrationsController } from "../src/integrations/integrations.controller";
import { NotificationsController } from "../src/notifications/notifications.controller";
import { PaymentController } from "../src/payment/payment.controller";
import { ProfileController } from "../src/profile/profile.controller";
import { SupportController } from "../src/support/support.controller";
import { UsersController } from "../src/users/users.controller";
import { createSwaggerDocument } from "../src/swagger.config";
import * as fs from "fs";
import * as path from "path";

async function generateOpenApi() {
  // AdminController (/are-you-sure-you-want-to-admin/*) and MetricsController (/metrics)
  // are intentionally excluded from the public OpenAPI contract.
  const moduleRef = await Test.createTestingModule({
    controllers: [
      AccountDataController,
      AnalyticsController,
      AuditController,
      AuthController,
      BillingController,
      ArtifactsController,
      CanvasController,
      ChatController,
      KnowledgeController,
      MapsController,
      MediaController,
      RemoteController,
      ShareController,
      VoiceController,
      WorkspaceController,
      HealthController,
      IntegrationsController,
      NotificationsController,
      PaymentController,
      ProfileController,
      SupportController,
      UsersController,
    ],
  })
    .useMocker(() => ({}))
    .compile();

  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
  );

  const document = createSwaggerDocument(app);

  const distDir = path.resolve(__dirname, "../dist");
  if (!fs.existsSync(distDir)) {
    fs.mkdirSync(distDir, { recursive: true });
  }

  const outputPath = path.join(distDir, "openapi.json");
  fs.writeFileSync(outputPath, JSON.stringify(document, null, 2), "utf8");

  console.log(
    `[OpenAPI] Successfully generated OpenAPI specification at ${outputPath}`,
  );

  await app.close();
  process.exit(0);
}

generateOpenApi().catch((err) => {
  console.error("[OpenAPI] Failed to generate specification:", err);
  process.exit(1);
});
