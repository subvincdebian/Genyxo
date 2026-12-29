import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { ChatModule } from "../chat/chat.module";
import { Conversation } from "../chat/conversation.entity";
import { ChatLibraryItem } from "../chat/library-item.entity";
import { GeneratedMedia } from "../chat/media/generated-media.entity";
import { Message } from "../chat/message.entity";
import { ChatProject } from "../chat/project.entity";
import { WorkspaceRecord } from "../chat/workspace/workspace-record.entity";
import { IntegrationsModule } from "../integrations/integrations.module";
import { InvoicesModule } from "../invoices/invoices.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { Transaction } from "../transactions/transaction.entity";
import { AuthSession } from "../users/auth-session.entity";
import { UsersModule } from "../users/users.module";
import { AccountDataController } from "./account-data.controller";
import { AccountDataService } from "./account-data.service";
import { AuditModule } from "../audit/audit.module";
import { MaintenanceController } from "./maintenance.controller";
import { OwnerProof } from "./owner-proof.service";
import { AccountDeletionService } from "./account-deletion.service";

@Module({
  imports: [
    ChatModule,
    UsersModule,
    IntegrationsModule,
    NotificationsModule,
    InvoicesModule,
    AuditModule,
    TypeOrmModule.forFeature([
      WorkspaceRecord,
      Conversation,
      Message,
      ChatProject,
      ChatLibraryItem,
      GeneratedMedia,
      Transaction,
      AuthSession,
    ]),
  ],
  controllers: [AccountDataController, MaintenanceController],
  providers: [AccountDataService, AccountDeletionService, OwnerProof],
  exports: [AccountDataService, AccountDeletionService],
})
export class AccountDataModule {}
