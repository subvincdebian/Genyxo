import { Global, Module } from "@nestjs/common";
import { AlertsService } from "./alerts.service";

/** Team alerts (Telegram, email, Sentry), available to every module. */
@Global()
@Module({
  providers: [AlertsService],
  exports: [AlertsService],
})
export class AlertsModule {}
