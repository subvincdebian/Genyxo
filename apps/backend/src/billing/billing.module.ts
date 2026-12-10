import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { BillingProfile } from "./billing-profile.entity";
import { BillingController } from "./billing.controller";
import { BillingService } from "./billing.service";
import { Transaction } from "../transactions/transaction.entity";
import { User } from "../users/user.entity";
import { Invoice } from "../invoices/invoice.entity";

@Module({
  imports: [
    TypeOrmModule.forFeature([BillingProfile, Transaction, User, Invoice]),
  ],
  controllers: [BillingController],
  providers: [BillingService],
  exports: [BillingService],
})
export class BillingModule {}
