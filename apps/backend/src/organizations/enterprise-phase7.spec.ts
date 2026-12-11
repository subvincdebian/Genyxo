import { generateKeyPairSync, createSign } from "crypto";
import { JwtService } from "@nestjs/jwt";
import {
  OrgRole,
  SsoProviderType,
  buildPostgresRlsMigrationSql,
  withTenantRls,
  RLS_TENANT_TABLES,
} from "@genyxo/db";
import { evaluateOrgAccess, OrgPermission } from "./rbac-abac.policy";
import { ApiKeysService, hashApiKey } from "./api-keys.service";
import { EnterpriseSsoService } from "../enterprise-auth/sso.service";
import { ScimService } from "../enterprise-auth/scim.service";
import { ByokCryptoService } from "../compliance/byok-crypto.service";
import { ZdrService } from "../compliance/zdr.service";
import { AuditService } from "../audit/audit.service";
import { SiemExportService } from "../audit/siem-export.service";

const ORG_A = "11111111-1111-4111-8111-111111111111";
const ORG_B = "22222222-2222-4222-8222-222222222222";

describe("Phase 7 Enterprise B2B Suite", () => {
  describe("1. Cross-Tenant IDOR & PostgreSQL RLS", () => {
    it("generates FORCE ROW LEVEL SECURITY policies for all tenant tables and append-only audit trigger", () => {
      const sql = buildPostgresRlsMigrationSql().join("\n");
      expect(sql).toContain(
        'ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY',
      );
      expect(sql).toContain(
        'ALTER TABLE "organizations" FORCE ROW LEVEL SECURITY',
      );
      for (const table of RLS_TENANT_TABLES) {
        expect(sql).toContain(
          `ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`,
        );
        expect(sql).toContain(
          `ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`,
        );
        expect(sql).toContain(`current_setting('app.current_org_id', true)`);
      }
      expect(sql).toContain('BEFORE UPDATE OR DELETE ON "audit_logs"');
    });

    it("blocks cross-tenant IDOR via app.current_org_id even when service query omits WHERE org_id", async () => {
      // Simulated PostgreSQL table with RLS policy enforced on app.current_org_id
      const workspacesTable = [
        { id: "ws-a1", org_id: ORG_A, name: "Org A Secret Workspace" },
        { id: "ws-b1", org_id: ORG_B, name: "Org B Confidential Workspace" },
      ];

      let txOrgId: string | null = null;
      const mockQueryRunner: any = {
        connection: { options: { type: "postgres" } },
        connect: jest.fn(),
        startTransaction: jest.fn(),
        commitTransaction: jest.fn(),
        rollbackTransaction: jest.fn(),
        release: jest.fn(() => {
          txOrgId = null;
        }),
        query: jest.fn(async (sql: string, params?: any[]) => {
          if (sql.includes("set_config('app.current_org_id'")) {
            txOrgId = params?.[0] ?? null;
            return [{ set_config: txOrgId }];
          }
          // Even a buggy query with NO WHERE org_id filter is filtered by PostgreSQL RLS
          if (sql === "SELECT * FROM workspaces") {
            return workspacesTable.filter((row) => row.org_id === txOrgId);
          }
          return [];
        }),
      };

      const mockDataSource: any = {
        createQueryRunner: () => mockQueryRunner,
      };

      const orgAResults = await withTenantRls(
        mockDataSource,
        ORG_A,
        async (qr) => qr.query("SELECT * FROM workspaces"),
      );

      expect(orgAResults).toHaveLength(1);
      expect(orgAResults[0].id).toBe("ws-a1");
      expect(orgAResults.some((r: any) => r.org_id === ORG_B)).toBe(false);
    });

    it("enforces RBAC roles and ABAC workspace & API-key scope boundaries", () => {
      expect(
        evaluateOrgAccess([OrgPermission.AUDIT_EXPORT], {
          role: OrgRole.AUDITOR,
        }),
      ).toBe(true);
      expect(
        evaluateOrgAccess([OrgPermission.API_KEYS_MANAGE], {
          role: OrgRole.AUDITOR,
        }),
      ).toBe(false);
      expect(
        evaluateOrgAccess([OrgPermission.BILLING_MANAGE], {
          role: OrgRole.BILLING_ADMIN,
        }),
      ).toBe(true);
      // ABAC workspace restriction for MEMBER
      expect(
        evaluateOrgAccess([OrgPermission.WORKSPACES_READ], {
          role: OrgRole.MEMBER,
          attributes: { allowedWorkspaceIds: ["ws-1"] },
          targetWorkspaceId: "ws-2",
        }),
      ).toBe(false);
      // API Key scope intersection
      expect(
        evaluateOrgAccess([OrgPermission.WORKSPACES_WRITE], {
          role: OrgRole.OWNER,
          apiKeyScopes: [OrgPermission.WORKSPACES_READ],
        }),
      ).toBe(false);
    });
  });

  describe("2. Scoped API Keys & Real-Time Revocation", () => {
    it("creates gx_live_ SHA-256 key, enforces scopes/rate-limit, and revokes in real time", async () => {
      const store = new Map<string, any>();
      const repo: any = {
        create: (data: any) => ({ id: "key-1", ...data }),
        save: async (entity: any) => {
          store.set(entity.id, { ...entity });
          return store.get(entity.id);
        },
        findOne: async ({ where }: any) => {
          for (const item of store.values()) {
            if (where.keyHash && item.keyHash === where.keyHash) return item;
            if (where.id && item.id === where.id && item.orgId === where.orgId)
              return item;
          }
          return null;
        },
      };

      const service = new ApiKeysService(repo);
      const { apiKey, rawKey } = await service.createKey({
        orgId: ORG_A,
        createdByUserId: 42,
        name: "CI Key",
        scopes: ["workspaces:read"],
        rateLimitRpm: 2,
      });

      expect(rawKey.startsWith("gx_live_")).toBe(true);
      expect(apiKey.keyHash).toBe(hashApiKey(rawKey));
      expect(apiKey.keyHash).not.toContain(rawKey);

      // Valid request within scope & RPM
      const validated = await service.validateKey(rawKey, "workspaces:read");
      expect(validated.orgId).toBe(ORG_A);

      // Out-of-scope rejected
      await expect(
        service.validateKey(rawKey, "billing:manage"),
      ).rejects.toThrow("API key missing required scope");

      // Real-time revocation
      await service.revokeKey(ORG_A, apiKey.id);
      await expect(service.validateKey(rawKey)).rejects.toThrow(
        "API key has been revoked",
      );
    });
  });

  describe("3. Enterprise SSO (SAML 2.0 & OIDC) and SCIM 2.0", () => {
    it("completes SAML 2.0 and OIDC SSO login for verified domain and rejects foreign domains", async () => {
      const org = {
        id: ORG_A,
        slug: "acme",
        domain: "acme.com",
        domainVerified: true,
      };
      const samlConn = {
        id: "sso-saml-1",
        orgId: ORG_A,
        provider: SsoProviderType.SAML,
        enabled: true,
        domain: "acme.com",
        idpEntityId: "https://idp.acme.com",
        idpSsoUrl: "https://idp.acme.com/sso",
      };
      const oidcConn = {
        id: "sso-oidc-1",
        orgId: ORG_A,
        provider: SsoProviderType.OIDC,
        enabled: true,
        domain: "acme.com",
        oidcIssuer: "https://login.acme.com",
        oidcClientId: "genyxo-client",
        oidcAuthorizationUrl: "https://login.acme.com/authorize",
      };

      const memberships: any[] = [];
      const auditMock: any = { record: jest.fn().mockResolvedValue(null) };
      const jwtService = new JwtService({ secret: "test-secret" });

      const ssoService = new EnterpriseSsoService(
        { findOne: async () => org } as any,
        {
          findOne: async ({ where }: any) =>
            where.provider === SsoProviderType.SAML ? samlConn : oidcConn,
        } as any,
        {
          findOne: async ({ where }: any) =>
            memberships.find(
              (m) => m.orgId === where.orgId && m.userId === where.userId,
            ) ?? null,
          create: (d: any) => ({ id: "mem-1", ...d }),
          save: async (m: any) => {
            memberships.push(m);
            return m;
          },
        } as any,
        jwtService,
        auditMock,
      );

      // SAML 2.0 login
      const future = new Date(Date.now() + 60_000).toISOString();
      const samlXml = `<samlp:Response><saml:Issuer>https://idp.acme.com</saml:Issuer><saml:Assertion><saml:Conditions NotOnOrAfter="${future}"/><saml:Subject><saml:NameID>alice@acme.com</saml:NameID></saml:Subject></saml:Assertion></samlp:Response>`;
      const samlRes = await ssoService.handleSamlAcs(
        "acme",
        Buffer.from(samlXml, "utf8").toString("base64"),
        async () => 101,
      );
      expect(samlRes.orgId).toBe(ORG_A);
      expect(samlRes.email).toBe("alice@acme.com");
      expect(samlRes.accessToken).toBeTruthy();

      // Foreign domain rejected
      const evilXml = `<samlp:Response><saml:Issuer>https://idp.acme.com</saml:Issuer><saml:Assertion><saml:Subject><saml:NameID>mallory@evil.com</saml:NameID></saml:Subject></saml:Assertion></samlp:Response>`;
      await expect(
        ssoService.handleSamlAcs(
          "acme",
          Buffer.from(evilXml, "utf8").toString("base64"),
          async () => 999,
        ),
      ).rejects.toThrow("does not match organization SSO domain");

      // OIDC login
      const { state, nonce } = await ssoService.initiateOidcLogin(
        "acme",
        "https://api.genyxo.com/cb",
      );
      const oidcRes = await ssoService.handleOidcCallback({
        orgSlug: "acme",
        state,
        claims: {
          email: "bob@acme.com",
          nonce,
          iss: "https://login.acme.com",
        },
        resolveUserIdByEmail: async () => 102,
      });
      expect(oidcRes.orgId).toBe(ORG_A);
      expect(oidcRes.provider).toBe(SsoProviderType.OIDC);

      // Cryptographic OIDC RS256 JWT signature verification
      const { privateKey, publicKey } = generateKeyPairSync("rsa", {
        modulusLength: 2048,
      });
      const header = Buffer.from(
        JSON.stringify({ alg: "RS256", typ: "JWT" }),
      ).toString("base64url");
      const payload = Buffer.from(
        JSON.stringify({
          email: "bob@acme.com",
          exp: Math.floor(Date.now() / 1000) + 300,
        }),
      ).toString("base64url");
      const signer = createSign("RSA-SHA256");
      signer.update(`${header}.${payload}`);
      const sig = signer.sign(privateKey).toString("base64url");
      const verified = ssoService.verifyOidcJwtSignature<{ email: string }>(
        `${header}.${payload}.${sig}`,
        publicKey.export({ type: "spki", format: "pem" }).toString(),
      );
      expect(verified.email).toBe("bob@acme.com");
    });

    it("provisions and deactivates employees via SCIM 2.0", async () => {
      const tokens: any[] = [];
      const memberships: any[] = [];
      const auditMock: any = { record: jest.fn().mockResolvedValue(null) };

      const scimService = new ScimService(
        {
          create: (d: any) => ({ id: "scim-tok-1", ...d }),
          save: async (t: any) => {
            tokens.push(t);
            return t;
          },
          findOne: async ({ where }: any) =>
            tokens.find((t) => t.tokenHash === where.tokenHash && t.active) ??
            null,
        } as any,
        {
          findOne: async ({ where }: any) =>
            memberships.find(
              (m) =>
                (where.id && m.id === where.id && m.orgId === where.orgId) ||
                (where.userId &&
                  m.userId === where.userId &&
                  m.orgId === where.orgId),
            ) ?? null,
          create: (d: any) => ({
            id: "mem-scim-1",
            createdAt: new Date(),
            updatedAt: new Date(),
            ...d,
          }),
          save: async (m: any) => {
            const idx = memberships.findIndex((x) => x.id === m.id);
            if (idx >= 0) memberships[idx] = m;
            else memberships.push(m);
            return m;
          },
        } as any,
        auditMock,
      );

      const { rawToken } = await scimService.createToken(ORG_A, "Okta");
      const authedOrgId = await scimService.authenticateBearer(
        `Bearer ${rawToken}`,
      );
      expect(authedOrgId).toBe(ORG_A);

      const created = await scimService.provisionUser(
        ORG_A,
        { userName: "carol@acme.com", externalId: "okta-123", active: true },
        async () => 201,
      );
      expect(created.active).toBe(true);

      const deactivated = await scimService.updateUserActiveStatus(
        ORG_A,
        created.id,
        false,
      );
      expect(deactivated.active).toBe(false);
    });
  });

  describe("4. Zero Data Retention (ZDR) & BYOK Envelope Encryption", () => {
    it("blocks DB/cache/Recall persistence and redacts logs when ZDR is enabled", async () => {
      const cryptoService = new ByokCryptoService();
      const zdrService = new ZdrService(cryptoService);
      const zdrOrg = { id: ORG_A, zdrEnabled: true, byokKmsKeyArn: null };

      expect(zdrService.shouldPersistToDb(zdrOrg)).toBe(false);
      expect(zdrService.shouldWriteToCache(zdrOrg)).toBe(false);
      expect(zdrService.shouldWriteToRecall(zdrOrg)).toBe(false);

      const storageResult = await zdrService.preparePayloadForStorage(
        zdrOrg,
        "Confidential M&A prompt",
      );
      expect(storageResult).toEqual({ mode: "zdr_dropped", stored: null });

      const logPayload = zdrService.sanitizeForLogging(zdrOrg, {
        requestId: "req-1",
        prompt: "Top secret",
        response: "Top secret answer",
      });
      expect(logPayload).toEqual({
        requestId: "req-1",
        prompt: "[REDACTED_BY_ZDR]",
        response: "[REDACTED_BY_ZDR]",
      });
    });

    it("encrypts and decrypts payloads with BYOK KMS envelope encryption bound to orgId AAD", async () => {
      const cryptoService = new ByokCryptoService();
      const zdrService = new ZdrService(cryptoService);
      const byokOrg = {
        id: ORG_A,
        zdrEnabled: false,
        byokKmsKeyArn: "arn:aws:kms:us-east-1:123456789012:key/org-a-key",
      };

      const prepared = await zdrService.preparePayloadForStorage(
        byokOrg,
        "Enterprise prompt",
      );
      expect(prepared.mode).toBe("byok_encrypted");
      if (prepared.mode === "byok_encrypted") {
        const decrypted = await cryptoService.decrypt(ORG_A, prepared.stored);
        expect(decrypted).toBe("Enterprise prompt");

        // Cross-tenant AAD mismatch fails decryption
        await expect(
          cryptoService.decrypt(ORG_B, prepared.stored),
        ).rejects.toThrow();
      }
    });
  });

  describe("5. Immutable Hash-Chained Audit Logs & SIEM Export", () => {
    it("builds a verifiable SHA-256 hash chain, detects tampering, and exports to SIEM", async () => {
      const logs: any[] = [];
      const auditRepo: any = {
        findOne: async ({ where }: any) => {
          const filtered = logs.filter((l) => l.orgId === where.orgId);
          return filtered.length ? filtered[filtered.length - 1] : null;
        },
        find: async ({ where }: any) =>
          logs.filter((l) => l.orgId === where.orgId),
        create: (d: any) => ({
          id: `log-${logs.length + 1}`,
          createdAt: new Date(),
          ...d,
        }),
        save: async (entry: any) => {
          logs.push(entry);
          return entry;
        },
      };

      const siemService = new SiemExportService();
      const auditService = new AuditService(auditRepo, siemService);

      await auditService.record({
        orgId: ORG_A,
        actorId: 1,
        action: "ORG_CREATED",
        resource: "organization",
        resourceId: ORG_A,
      });
      await auditService.record({
        orgId: ORG_A,
        actorId: 1,
        action: "API_KEY_CREATED",
        resource: "api_key",
        resourceId: "key-1",
      });

      const validCheck = await auditService.verifyChain(ORG_A);
      expect(validCheck).toEqual({ valid: true, checkedCount: 2 });

      // SIEM export (S3 NDJSON)
      const exportResult = await siemService.exportBatch(logs, {
        provider: "s3",
        bucket: "acme-siem-logs",
      });
      expect(exportResult.exportedCount).toBe(2);
      expect(exportResult.destination).toContain("s3://acme-siem-logs/");

      // Tamper with entry #1 -> chain verification must fail
      logs[0].action = "TAMPERED_ACTION";
      const tamperedCheck = await auditService.verifyChain(ORG_A);
      expect(tamperedCheck.valid).toBe(false);
      expect(tamperedCheck.brokenAtSequence).toBe(1);
    });
  });
});
