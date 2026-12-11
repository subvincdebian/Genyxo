import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Invoice, InvoiceSequence } from "./invoice.entity";
import { InvoicesService } from "./invoices.service";
import { InvoicesController } from "./invoices.controller";
import { BillingModule } from "../billing/billing.module";
import { Transaction } from "../transactions/transaction.entity";
import { User } from "../users/user.entity";

/** Tax invoices: gapless numbering, server-rendered PDFs. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Invoice, InvoiceSequence, Transaction, User]),
    BillingModule,
  ],
  providers: [InvoicesService],
  controllers: [InvoicesController],
  exports: [InvoicesService],
})
export class InvoicesModule {}
