import { AsyncLocalStorage } from "async_hooks";
import { Injectable } from "@nestjs/common";
import { DataSource, QueryRunner } from "typeorm";
import { OrgRole, withTenantRls } from "@genyxo/db";

export interface TenantContextData {
  orgId: string;
  userId?: number;
  orgRole?: OrgRole;
  apiKeyId?: string;
  scopes?: string[];
  zdrEnabled?: boolean;
  byokKmsKeyArn?: string | null;
}

@Injectable()
export class TenantContextService {
  private readonly storage = new AsyncLocalStorage<TenantContextData>();

  run<T>(ctx: TenantContextData, fn: () => T): T {
    return this.storage.run(ctx, fn);
  }

  get(): TenantContextData | undefined {
    return this.storage.getStore();
  }

  getOrgIdOrThrow(): string {
    const ctx = this.storage.getStore();
    if (!ctx?.orgId) {
      throw new Error(
        "Tenant context is missing: app.current_org_id is not set",
      );
    }
    return ctx.orgId;
  }

  isZdrEnabled(): boolean {
    return Boolean(this.storage.getStore()?.zdrEnabled);
  }

  async withRls<T>(
    dataSource: DataSource,
    fn: (queryRunner: QueryRunner) => Promise<T>,
    explicitOrgId?: string,
  ): Promise<T> {
    const orgId = explicitOrgId ?? this.getOrgIdOrThrow();
    return withTenantRls(dataSource, orgId, fn);
  }
}
