import { Injectable, Logger, Optional } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Organization } from "@genyxo/db";
import { Repository } from "typeorm";

export type PolicyEffect = "permit" | "forbid";
export type PolicyAction =
  "mcp:list" | "mcp:invoke" | "tool:read" | "tool:mutate" | "*";

export interface PolicyPrincipalMatcher {
  orgIds?: string[];
  departments?: string[];
  roles?: string[];
  userIds?: string[];
}

export interface PolicyResourceMatcher {
  /** MCP server or plugin IDs (supports "*" or glob patterns like "github*"). */
  mcpServers?: string[];
  /** Tool names (supports "*" or glob patterns like "*delete*", "github__create_*"). */
  tools?: string[];
  /** Restrict by whether the tool mutates external state. */
  mutating?: boolean;
  /** Restrict by risk level ("low" | "high"). */
  riskLevels?: Array<"low" | "high">;
}

export interface PolicyConditions {
  requireConfirmation?: boolean;
  allowedEnvironments?: string[];
}

/**
 * Cedar-inspired declarative policy statement for MCP servers and tools.
 * Semantics: any matching `forbid` overrides all `permit` statements.
 */
export interface McpPolicyStatement {
  id: string;
  effect: PolicyEffect;
  description?: string;
  principals: PolicyPrincipalMatcher;
  actions: PolicyAction[];
  resources: PolicyResourceMatcher;
  conditions?: PolicyConditions;
}

export interface PolicyEvaluationInput {
  principal: {
    orgId?: string;
    userId?: string | number;
    department?: string;
    role?: string;
  };
  action: Exclude<PolicyAction, "*">;
  resource: {
    mcpServer: string;
    toolName: string;
    mutating: boolean;
    riskLevel?: "low" | "high";
  };
  context?: {
    environment?: string;
  };
}

export interface PolicyDecision {
  allowed: boolean;
  effect: "permit" | "forbid" | "default_allow" | "default_deny";
  matchedPolicyId?: string;
  reason: string;
  requireConfirmation?: boolean;
  evaluatedBy: "cedar" | "opa";
}

function globMatch(pattern: string, value: string): boolean {
  if (pattern === "*") return true;
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`, "i").test(value);
}

function matchesAny(
  patterns: string[] | undefined,
  value: string | undefined,
): boolean {
  if (!patterns || patterns.length === 0) return true;
  if (!value) return false;
  return patterns.some((p) => globMatch(p, value));
}

@Injectable()
export class McpPolicyEngine {
  private readonly logger = new Logger(McpPolicyEngine.name);
  private readonly orgPolicies = new Map<string, McpPolicyStatement[]>();
  private readonly loadedOrgs = new Set<string>();
  private readonly opaUrl: string;
  private readonly opaFailClosed: boolean;

  constructor(
    @Optional()
    @InjectRepository(Organization)
    private readonly orgRepo?: Repository<Organization>,
  ) {
    this.opaUrl = (process.env.OPA_URL || "").replace(/\/+$/, "");
    this.opaFailClosed = process.env.OPA_FAIL_CLOSED === "true";
  }

  /** Replaces the active Cedar-style policy set for an organization in memory. */
  setOrgPolicies(orgId: string, statements: McpPolicyStatement[]): void {
    this.orgPolicies.set(orgId, [...statements]);
    this.loadedOrgs.add(orgId);
  }

  /** Persists the organization's MCP policies into Organization.settings.mcpPolicies (Postgres JSONB) and updates the local cache. */
  async saveOrgPolicies(
    orgId: string,
    statements: McpPolicyStatement[],
  ): Promise<McpPolicyStatement[]> {
    this.setOrgPolicies(orgId, statements);
    if (this.orgRepo) {
      const org = await this.orgRepo.findOne({ where: { id: orgId } });
      if (org) {
        const settings = org.settings ?? {};
        org.settings = { ...settings, mcpPolicies: statements };
        await this.orgRepo.save(org);
      }
    }
    return this.getOrgPolicies(orgId);
  }

  /** Loads policies from Postgres once per orgId if not yet hydrated in memory. */
  async loadOrgPolicies(orgId: string): Promise<McpPolicyStatement[]> {
    if (!this.loadedOrgs.has(orgId) && this.orgRepo) {
      this.loadedOrgs.add(orgId);
      const org = await this.orgRepo.findOne({ where: { id: orgId } });
      const stored = (org?.settings as Record<string, unknown> | null)
        ?.mcpPolicies;
      if (Array.isArray(stored)) {
        this.orgPolicies.set(orgId, stored as McpPolicyStatement[]);
      }
    }
    return this.getOrgPolicies(orgId);
  }

  /** Returns the configured policies for an organization. */
  getOrgPolicies(orgId: string): McpPolicyStatement[] {
    return this.orgPolicies.get(orgId) ?? [];
  }

  /**
   * Evaluates whether a principal may perform `action` on an MCP server/tool.
   * When `OPA_URL` is configured, delegates to Open Policy Agent first,
   * falling back to the built-in Cedar evaluator unless `OPA_FAIL_CLOSED=true`.
   */
  async evaluate(input: PolicyEvaluationInput): Promise<PolicyDecision> {
    if (input.principal.orgId && !this.loadedOrgs.has(input.principal.orgId)) {
      await this.loadOrgPolicies(input.principal.orgId);
    }
    if (this.opaUrl) {
      const opaDecision = await this.evaluateOpa(input);
      if (opaDecision) return opaDecision;
      if (this.opaFailClosed) {
        return {
          allowed: false,
          effect: "forbid",
          reason: "OPA policy engine unavailable (fail-closed)",
          evaluatedBy: "opa",
        };
      }
    }

    return this.evaluateCedar(input);
  }

  /** Synchronous Cedar-style evaluation (forbid-overrides-permit). */
  evaluateCedar(input: PolicyEvaluationInput): PolicyDecision {
    const orgId = input.principal.orgId;
    const policies = orgId ? this.orgPolicies.get(orgId) : undefined;

    // If the org has not configured custom MCP policies, allow by default
    // so existing workspaces continue working without disruption.
    if (!policies || policies.length === 0) {
      return {
        allowed: true,
        effect: "default_allow",
        reason: "No organization MCP policies configured",
        evaluatedBy: "cedar",
      };
    }

    let matchedPermit: McpPolicyStatement | undefined;

    for (const stmt of policies) {
      if (!this.statementMatches(stmt, input)) continue;

      if (stmt.effect === "forbid") {
        return {
          allowed: false,
          effect: "forbid",
          matchedPolicyId: stmt.id,
          reason:
            stmt.description ||
            `Denied by policy "${stmt.id}" for ${input.resource.mcpServer}/${input.resource.toolName}`,
          evaluatedBy: "cedar",
        };
      }
      if (stmt.effect === "permit" && !matchedPermit) {
        matchedPermit = stmt;
      }
    }

    if (matchedPermit) {
      return {
        allowed: true,
        effect: "permit",
        matchedPolicyId: matchedPermit.id,
        reason:
          matchedPermit.description ||
          `Permitted by policy "${matchedPermit.id}"`,
        requireConfirmation: matchedPermit.conditions?.requireConfirmation,
        evaluatedBy: "cedar",
      };
    }

    // When an org has explicit policies configured, default-deny anything not permitted.
    return {
      allowed: false,
      effect: "default_deny",
      reason: `No matching permit policy for department "${input.principal.department || "unknown"}" on ${input.resource.mcpServer}/${input.resource.toolName}`,
      evaluatedBy: "cedar",
    };
  }

  private statementMatches(
    stmt: McpPolicyStatement,
    input: PolicyEvaluationInput,
  ): boolean {
    const p = stmt.principals;
    if (!matchesAny(p.orgIds, input.principal.orgId)) return false;
    if (!matchesAny(p.departments, input.principal.department)) return false;
    if (!matchesAny(p.roles, input.principal.role)) return false;
    if (
      !matchesAny(
        p.userIds,
        input.principal.userId !== undefined
          ? String(input.principal.userId)
          : undefined,
      )
    ) {
      return false;
    }

    if (!stmt.actions.includes("*") && !stmt.actions.includes(input.action)) {
      return false;
    }

    const r = stmt.resources;
    if (!matchesAny(r.mcpServers, input.resource.mcpServer)) return false;
    if (!matchesAny(r.tools, input.resource.toolName)) return false;
    if (r.mutating !== undefined && r.mutating !== input.resource.mutating) {
      return false;
    }
    if (
      r.riskLevels &&
      r.riskLevels.length > 0 &&
      (!input.resource.riskLevel ||
        !r.riskLevels.includes(input.resource.riskLevel))
    ) {
      return false;
    }

    const c = stmt.conditions;
    if (
      c?.allowedEnvironments &&
      c.allowedEnvironments.length > 0 &&
      (!input.context?.environment ||
        !c.allowedEnvironments.includes(input.context.environment))
    ) {
      return false;
    }

    return true;
  }

  private async evaluateOpa(
    input: PolicyEvaluationInput,
  ): Promise<PolicyDecision | null> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      try {
        const res = await fetch(`${this.opaUrl}/v1/data/genyxo/mcp/decision`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input }),
          signal: controller.signal,
        });
        if (!res.ok) {
          this.logger.warn(`OPA returned HTTP ${res.status}`);
          return null;
        }
        const body = (await res.json()) as {
          result?: {
            allow?: boolean;
            reason?: string;
            policy_id?: string;
            require_confirmation?: boolean;
          };
        };
        if (!body.result || typeof body.result.allow !== "boolean") {
          return null;
        }
        return {
          allowed: body.result.allow,
          effect: body.result.allow ? "permit" : "forbid",
          matchedPolicyId: body.result.policy_id,
          reason:
            body.result.reason ||
            (body.result.allow ? "Permitted by OPA" : "Denied by OPA"),
          requireConfirmation: body.result.require_confirmation,
          evaluatedBy: "opa",
        };
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      this.logger.warn(
        `OPA evaluation failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }
}
