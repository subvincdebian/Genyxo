import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { BillingProfile } from "./billing-profile.entity";
import { BillingController } from "./billing.controller";
import { BillingService } from "./billing.service";
import { OrgBillingController } from "./org-billing.controller";
import { OrganizationsModule } from "../organizations/organizations.module";
import { StripeBillingService } from "./stripe-billing.service";
import { ClickHouseAnalyticsService } from "../analytics/clickhouse.service";
import { Transaction } from "../transactions/transaction.entity";
import { User } from "../users/user.entity";
import { Invoice } from "../invoices/invoice.entity";

@Module({
  imports: [
    OrganizationsModule,
    TypeOrmModule.forFeature([BillingProfile, Transaction, User, Invoice]),
  ],
  controllers: [BillingController, OrgBillingController],
  providers: [BillingService, StripeBillingService, ClickHouseAnalyticsService],
  exports: [BillingService, StripeBillingService, ClickHouseAnalyticsService],
})
export class BillingModule {}
