import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { InvoicesModule } from "../invoices/invoices.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { PaymentModule } from "../payment/payment.module";
import { Transaction } from "../transactions/transaction.entity";
import { User } from "../users/user.entity";
import { UsersModule } from "../users/users.module";
import { AdminController } from "./admin.controller";
import { AdminService } from "./admin.service";
import { SystemService } from "./system.service";

@Module({
  imports: [
    TypeOrmModule.forFeature([User, Transaction]),
    PaymentModule,
    InvoicesModule,
    NotificationsModule,
    UsersModule,
  ],
  providers: [AdminService, SystemService],
  controllers: [AdminController],
})
export class AdminModule {}
