import { Module, Global } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Notification } from "./notification.entity";
import { NotificationsController } from "./notifications.controller";
import { NotificationsService } from "./notifications.service";
import { NotificationsGateway } from "./notifications.gateway";
import { UnreadCountService } from "./unread-count.service";
import { JwtModule } from "@nestjs/jwt";
import { UsersModule } from "../users/users.module";

@Global()
@Module({
  imports: [
    UsersModule,
    TypeOrmModule.forFeature([Notification]),
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: process.env.JWT_SECRET,
        signOptions: { expiresIn: "7d" },
      }),
    }),
  ],
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationsGateway, UnreadCountService],
  exports: [NotificationsService, NotificationsGateway],
})
export class NotificationsModule {}
