import { BillingModule } from "../billing/billing.module";
import { InvoicesModule } from "../invoices/invoices.module";
import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { ConfigModule } from "@nestjs/config";
import { Transaction } from "../transactions/transaction.entity";
import { UsersModule } from "../users/users.module";
import { PaymentController } from "./payment.controller";
import { PaymentService } from "./payment.service";
import { PaymentEvent } from "./payment-event.entity";
import { NowPaymentsClient } from "./nowpayments.client";
import { PaymentReconciliationService } from "./payment-reconciliation.service";

@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forFeature([Transaction, PaymentEvent]),
    UsersModule,
    BillingModule,
    InvoicesModule,
  ],
  providers: [PaymentService, NowPaymentsClient, PaymentReconciliationService],
  controllers: [PaymentController],
  exports: [PaymentService],
})
export class PaymentModule {}
