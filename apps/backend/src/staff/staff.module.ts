import { Global, Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AuthModule } from "../auth/auth.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { UsersModule } from "../users/users.module";
import { SecondStep } from "./second-step.service";
import { StaffAccess } from "./staff-access.service";
import { StaffArrival } from "./staff-arrival.service";
import { StaffArrivalController } from "./staff-arrival.controller";
import { StaffController } from "./staff.controller";
import { StaffGuard } from "./staff.guard";
import { StaffMember } from "./staff-member.entity";
import { StaffService } from "./staff.service";

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([StaffMember]),
    UsersModule,
    AuthModule,
    NotificationsModule,
  ],
  controllers: [StaffController, StaffArrivalController],
  providers: [StaffAccess, StaffGuard, StaffService, SecondStep, StaffArrival],
  exports: [StaffAccess, StaffGuard],
})
export class StaffModule {}
