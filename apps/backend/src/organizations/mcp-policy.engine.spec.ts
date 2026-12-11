import { McpPolicyEngine, McpPolicyStatement } from "./mcp-policy.engine";

describe("McpPolicyEngine", () => {
  let engine: McpPolicyEngine;

  beforeEach(() => {
    delete process.env.OPA_URL;
    delete process.env.OPA_FAIL_CLOSED;
    engine = new McpPolicyEngine();
  });

  it("allows by default when an org has no policies configured", async () => {
    const decision = await engine.evaluate({
      principal: { orgId: "org-1", department: "engineering", role: "member" },
      action: "tool:mutate",
      resource: {
        mcpServer: "github",
        toolName: "github__create_issue",
        mutating: true,
      },
    });
    expect(decision.allowed).toBe(true);
    expect(decision.effect).toBe("default_allow");
    expect(decision.evaluatedBy).toBe("cedar");
  });

  it("enforces department-scoped MCP server and mutating tool policies with forbid-overrides-permit", async () => {
    const policies: McpPolicyStatement[] = [
      {
        id: "eng-github-all",
        effect: "permit",
        description: "Engineering can use GitHub MCP tools",
        principals: { departments: ["engineering"] },
        actions: ["mcp:list", "mcp:invoke", "tool:read", "tool:mutate"],
        resources: { mcpServers: ["github"], tools: ["*"] },
        conditions: { requireConfirmation: true },
      },
      {
        id: "forbid-repo-delete",
        effect: "forbid",
        description: "Nobody in engineering may delete repositories",
        principals: { departments: ["engineering"] },
        actions: ["tool:mutate", "mcp:invoke"],
        resources: {
          mcpServers: ["github"],
          tools: ["*delete*repo*"],
          mutating: true,
        },
      },
      {
        id: "sales-crm-read-only",
        effect: "permit",
        description: "Sales can read HubSpot/Salesforce but not mutate",
        principals: { departments: ["sales"] },
        actions: ["mcp:list", "tool:read"],
        resources: { mcpServers: ["hubspot", "salesforce"], mutating: false },
      },
    ];
    engine.setOrgPolicies("org-acme", policies);

    // Engineering creating an issue -> permitted with confirmation
    const d1 = await engine.evaluate({
      principal: {
        orgId: "org-acme",
        department: "engineering",
        role: "member",
      },
      action: "tool:mutate",
      resource: {
        mcpServer: "github",
        toolName: "github__create_issue",
        mutating: true,
      },
    });
    expect(d1.allowed).toBe(true);
    expect(d1.matchedPolicyId).toBe("eng-github-all");
    expect(d1.requireConfirmation).toBe(true);

    // Engineering deleting a repo -> forbidden (forbid overrides permit)
    const d2 = await engine.evaluate({
      principal: {
        orgId: "org-acme",
        department: "engineering",
        role: "member",
      },
      action: "tool:mutate",
      resource: {
        mcpServer: "github",
        toolName: "github__delete_repository",
        mutating: true,
      },
    });
    expect(d2.allowed).toBe(false);
    expect(d2.effect).toBe("forbid");
    expect(d2.matchedPolicyId).toBe("forbid-repo-delete");

    // Sales trying to access GitHub -> default_deny
    const d3 = await engine.evaluate({
      principal: { orgId: "org-acme", department: "sales", role: "member" },
      action: "tool:read",
      resource: {
        mcpServer: "github",
        toolName: "github__list_repos",
        mutating: false,
      },
    });
    expect(d3.allowed).toBe(false);
    expect(d3.effect).toBe("default_deny");

    // Sales reading HubSpot -> permitted
    const d4 = await engine.evaluate({
      principal: { orgId: "org-acme", department: "sales", role: "member" },
      action: "tool:read",
      resource: {
        mcpServer: "hubspot",
        toolName: "hubspot__search_contacts",
        mutating: false,
      },
    });
    expect(d4.allowed).toBe(true);
    expect(d4.matchedPolicyId).toBe("sales-crm-read-only");

    // Sales mutating HubSpot -> default_deny
    const d5 = await engine.evaluate({
      principal: { orgId: "org-acme", department: "sales", role: "member" },
      action: "tool:mutate",
      resource: {
        mcpServer: "hubspot",
        toolName: "hubspot__delete_contact",
        mutating: true,
      },
    });
    expect(d5.allowed).toBe(false);
  });
});
