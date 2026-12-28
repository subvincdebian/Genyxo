import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { JwtModule } from "@nestjs/jwt";
import { ConfigModule, ConfigService } from "@nestjs/config";
import {
  Organization,
  OrgMembership,
  SsoConnection,
  ScimToken,
} from "@genyxo/db";
import { EnterpriseSsoService } from "./sso.service";
import { ScimService } from "./scim.service";
import { EnterpriseAuthController } from "./enterprise-auth.controller";
import { UsersModule } from "../users/users.module";
import { AuthModule } from "../auth/auth.module";
import { AuditModule } from "../audit/audit.module";
import { OrganizationsModule } from "../organizations/organizations.module";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Organization,
      OrgMembership,
      SsoConnection,
      ScimToken,
    ]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>("JWT_SECRET"),
        signOptions: { expiresIn: "1h" },
      }),
    }),
    UsersModule,
    AuthModule,
    AuditModule,
    OrganizationsModule,
  ],
  controllers: [EnterpriseAuthController],
  providers: [EnterpriseSsoService, ScimService],
  exports: [EnterpriseSsoService, ScimService],
})
export class EnterpriseAuthModule {}
