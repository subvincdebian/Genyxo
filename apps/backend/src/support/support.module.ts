import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { EmailModule } from "../email/email.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { StaffSupportController } from "./staff-support.controller";
import { SupportFile, SupportMessage } from "./support-message.entity";
import { SupportController } from "./support.controller";
import { SupportTicket } from "./support.entity";
import { SupportService } from "./support.service";

@Module({
  imports: [
    TypeOrmModule.forFeature([SupportTicket, SupportMessage, SupportFile]),
    NotificationsModule,
    EmailModule,
  ],
  controllers: [SupportController, StaffSupportController],
  providers: [SupportService],
})
export class SupportModule {}
