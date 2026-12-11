import { Module } from "@nestjs/common";
import { ByokCryptoService } from "./byok-crypto.service";
import { ZdrService } from "./zdr.service";

@Module({
  providers: [ByokCryptoService, ZdrService],
  exports: [ByokCryptoService, ZdrService],
})
export class ComplianceModule {}
