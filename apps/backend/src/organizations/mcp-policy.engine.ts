import { Injectable, Logger, Optional } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Organization, OrgMembership } from "@genyxo/db";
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

const POLICY_TTL_MS = 60_000;
const MEMBERS_TTL_MS = 30_000;

function globMatch(pattern: string, value: string): boolean {
  if (pattern === "*") return true;
  const mask = pattern.toLowerCase();
  const text = value.toLowerCase();
  let at = 0;
  let step = 0;
  let star = -1;
  let resume = 0;
  while (at < text.length) {
    if (mask[step] === "*") {
      star = step++;
      resume = at;
    } else if (
      step < mask.length &&
      (mask[step] === "?" || mask[step] === text[at])
    ) {
      step += 1;
      at += 1;
    } else if (star >= 0) {
      step = star + 1;
      at = ++resume;
    } else return false;
  }
  while (mask[step] === "*") step += 1;
  return step === mask.length;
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
  private readonly loads = new Map<
    string,
    { at: number; done: Promise<void> }
  >();
  private readonly opaUrl: string;
  private readonly opaFailClosed: boolean;

  constructor(
    @Optional()
    @InjectRepository(Organization)
    private readonly orgRepo?: Repository<Organization>,
    @Optional()
    @InjectRepository(OrgMembership)
    private readonly memberships?: Repository<OrgMembership>,
  ) {
    this.opaUrl = (process.env.OPA_URL || "").replace(/\/+$/, "");
    this.opaFailClosed = process.env.OPA_FAIL_CLOSED !== "false";
  }

  /** Replaces the active Cedar-style policy set for an organization in memory. */
  setOrgPolicies(orgId: string, statements: McpPolicyStatement[]): void {
    this.orgPolicies.set(orgId, [...statements]);
    this.loads.set(orgId, { at: Date.now(), done: Promise.resolve() });
  }

  /** Persists the organization's MCP policies into Organization.settings.mcpPolicies (Postgres JSONB) and updates the local cache. */
  async saveOrgPolicies(
    orgId: string,
    statements: McpPolicyStatement[],
  ): Promise<McpPolicyStatement[]> {
    if (this.orgRepo) {
      const org = await this.orgRepo.findOne({ where: { id: orgId } });
      if (org) {
        const settings = org.settings ?? {};
        org.settings = { ...settings, mcpPolicies: statements };
        await this.orgRepo.save(org);
      }
    }
    this.setOrgPolicies(orgId, statements);
    return this.getOrgPolicies(orgId);
  }

  async loadOrgPolicies(orgId: string): Promise<McpPolicyStatement[]> {
    if (this.orgRepo) {
      let load = this.loads.get(orgId);
      if (!load || Date.now() - load.at > POLICY_TTL_MS) {
        load = { at: Date.now(), done: this.readPolicies(orgId) };
        this.loads.set(orgId, load);
      }
      try {
        await load.done;
      } catch (error) {
        if (this.loads.get(orgId) === load) this.loads.delete(orgId);
        throw error;
      }
    }
    return this.getOrgPolicies(orgId);
  }

  private async readPolicies(orgId: string) {
    const org = await this.orgRepo!.findOne({ where: { id: orgId } });
    const stored = (org?.settings as Record<string, unknown> | null)
      ?.mcpPolicies;
    this.orgPolicies.set(
      orgId,
      Array.isArray(stored) ? (stored as McpPolicyStatement[]) : [],
    );
  }

  async evaluateForUser(
    userId: number,
    action: PolicyEvaluationInput["action"],
    resource: PolicyEvaluationInput["resource"],
  ): Promise<PolicyDecision> {
    let decision: PolicyDecision = {
      allowed: true,
      effect: "default_allow",
      reason: "No organization MCP policies configured",
      evaluatedBy: "cedar",
    };
    let requireConfirmation = false;
    for (const member of await this.membershipsOf(userId)) {
      const department = member.attributes?.department;
      decision = await this.evaluate({
        principal: {
          orgId: member.orgId,
          userId,
          role: member.role,
          department: typeof department === "string" ? department : undefined,
        },
        action,
        resource,
      });
      if (!decision.allowed) return decision;
      requireConfirmation ||= Boolean(decision.requireConfirmation);
    }
    return { ...decision, requireConfirmation };
  }

  private readonly members = new Map<
    number,
    { at: number; rows: Promise<OrgMembership[]> }
  >();
  private membershipsOf(userId: number): Promise<OrgMembership[]> {
    if (!this.memberships) return Promise.resolve([]);
    const known = this.members.get(userId);
    if (known && Date.now() - known.at < MEMBERS_TTL_MS) return known.rows;
    if (this.members.size > 5000) this.members.clear();
    const rows = this.memberships.find({ where: { userId, active: true } });
    this.members.set(userId, { at: Date.now(), rows });
    rows.catch(() => this.members.delete(userId));
    return rows;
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
    if (input.principal.orgId) {
      try {
        await this.loadOrgPolicies(input.principal.orgId);
      } catch (error) {
        this.logger.error(
          `Policies of organization ${input.principal.orgId} could not be read: ${error instanceof Error ? error.message : "unknown"}`,
        );
        return {
          allowed: false,
          effect: "forbid",
          reason: "The organization's rules could not be read. Try again soon.",
          evaluatedBy: "cedar",
        };
      }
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
