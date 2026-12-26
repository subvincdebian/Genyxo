import {
  NativeSourcePolicy,
  type AccountSession,
  type GrantScope,
  type SourceAuthorizationAuthority,
  type TrustedDispatchPlan,
} from "./source-policy";

const peer: AccountSession = {
  accountId: 10,
  tenantId: "synthetic-org-a",
  sessionId: "synthetic-session-a",
};
const requestId = "native-source-turn-01";
const grantId = "A".repeat(43);
const getPlan = (): TrustedDispatchPlan => ({
  ...peer,
  requestId,
  projectId: "project-a",
  attachments: [
    { sourceId: "first", sourceVersion: "rev-1", fragmentSetId: "manifest-a" },
    { sourceId: "second", sourceVersion: "rev-3", fragmentSetId: "manifest-b" },
  ],
  recipientId: "processor-a",
  modelId: "vendor/model-v1",
  dispatchProfileId: "direct-1",
  dispatchProfileVersion: "v2",
  channel: "desktop",
  mode: "restricted-ephemeral-v1",
  attempt: "initial",
  delivery: "direct",
  capabilities: {
    fallback: false,
    retry: false,
    redirect: false,
    tools: false,
    plugins: false,
    webSearch: false,
    memory: false,
    codeExecution: false,
    scheduledWork: false,
    sharedHistory: false,
    persistSharedConversation: false,
  },
});

function shape(plan: TrustedDispatchPlan): GrantScope {
  const {
    channel: _channel,
    mode: _mode,
    attempt: _attempt,
    delivery: _delivery,
    capabilities: _capabilities,
    ...scope
  } = plan;
  return scope;
}

function setup(options: { enabled?: boolean } = { enabled: true }) {
  const state = {
    resolved: getPlan() as TrustedDispatchPlan | null,
    active: getPlan() as TrustedDispatchPlan | null,
    hasAcl: true,
    hasSession: true,
    approved: true,
    revoked: false,
    spent: false,
    now: 10,
    until: 12,
  };
  // The fake is synchronous inside the atomic region, like a transaction;
  // no real sources, credentials, storage, endpoint, provider or network.
  // It independently checks the current ACL, manifest and pinned dispatch plan.
  const approvedPlan = getPlan();
  const authority = {
    resolveDispatch: jest.fn(
      async (_peer: AccountSession, _requestId: string) =>
        state.resolved && structuredClone(state.resolved),
    ),
    consumeIfCurrent: jest.fn(
      async (
        key: string,
        scope: GrantScope,
      ): Promise<"consumed" | "denied"> => {
        if (
          key !== grantId ||
          !state.active ||
          !state.approved ||
          !state.hasAcl ||
          !state.hasSession ||
          state.revoked ||
          state.spent ||
          state.until <= state.now ||
          JSON.stringify(state.active) !== JSON.stringify(approvedPlan) ||
          // Compare key/value identity; object insertion order is not semantic.
          !Object.entries(shape(approvedPlan)).every(
            ([k, v]) =>
              JSON.stringify(scope[k as keyof GrantScope]) ===
              JSON.stringify(v),
          )
        )
          return "denied";
        state.spent = true;
        return "consumed";
      },
    ),
  } satisfies SourceAuthorizationAuthority;
  return {
    state,
    authority,
    policy: new NativeSourcePolicy(authority, options),
  };
}

describe("restricted native source authorization (no outbound dispatch)", () => {
  it("defaults off and does not resolve request metadata", async () => {
    const { policy, authority } = setup({});
    expect(await policy.authorize(peer, requestId, grantId)).toEqual({
      state: "disabled",
    });
    expect(authority.resolveDispatch).not.toHaveBeenCalled();
    expect(authority.consumeIfCurrent).not.toHaveBeenCalled();
  });

  it("consumes once even on simultaneous requests, exactly for the scoped ordered fragments", async () => {
    const { policy, authority } = setup();
    const outcomes = await Promise.all(
      Array.from({ length: 12 }, () =>
        policy.authorize(peer, requestId, grantId),
      ),
    );
    expect(outcomes.filter((r) => r.state === "authorized")).toEqual([
      { state: "authorized" },
    ]);
    expect(outcomes.filter((r) => r.state === "denied")).toHaveLength(11);
    expect(authority.consumeIfCurrent.mock.calls).toEqual(
      Array.from({ length: 12 }, () => [grantId, shape(getPlan())]),
    );
  });

  it.each([
    { accountId: 11 },
    { tenantId: "another-tenant" },
    { sessionId: "another-profile" },
  ])(
    "does not accept identity drift before consulting the grant",
    async (override) => {
      const { policy, authority } = setup();
      expect(
        await policy.authorize({ ...peer, ...override }, requestId, grantId),
      ).toEqual({ state: "denied" });
      expect(authority.consumeIfCurrent).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["another project", { projectId: "project-b" }],
    ["another recipient", { recipientId: "processor-b" }],
    ["another model on same recipient", { modelId: "vendor/model-v2" }],
    ["another route", { dispatchProfileId: "other-route" }],
    ["changed endpoint configuration", { dispatchProfileVersion: "v3" }],
    [
      "another fragment set",
      {
        attachments: [
          { ...getPlan().attachments[0], fragmentSetId: "diff" },
          getPlan().attachments[1],
        ],
      },
    ],
    [
      "changed source",
      {
        attachments: [
          { ...getPlan().attachments[0], sourceId: "other" },
          getPlan().attachments[1],
        ],
      },
    ],
    [
      "changed version",
      {
        attachments: [
          { ...getPlan().attachments[0], sourceVersion: "rev-2" },
          getPlan().attachments[1],
        ],
      },
    ],
    [
      "excluded fragment set without new consent",
      { attachments: [getPlan().attachments[1]] },
    ],
    ["different order", { attachments: [...getPlan().attachments].reverse() }],
  ] satisfies Array<[string, Partial<TrustedDispatchPlan>]>)(
    "does not consume previous approval for %s",
    async (_why, patch) => {
      const { state, policy } = setup();
      state.resolved = { ...getPlan(), ...patch };
      expect(await policy.authorize(peer, requestId, grantId)).toEqual({
        state: "denied",
      });
      expect(state.spent).toBe(false);
    },
  );

  it.each([
    ["web", { channel: "web" }],
    ["ordinary chat", { mode: "regular" }],
    ["fallback", { attempt: "fallback" }],
    ["retry to same model", { attempt: "retry" }],
    ["indirect or unknown downstream", { delivery: "relayed" }],
    ["empty manifest", { attachments: [] }],
    [
      "duplicate source",
      { attachments: [getPlan().attachments[0], getPlan().attachments[0]] },
    ],
    [
      "runtime may redirect",
      { capabilities: { ...getPlan().capabilities, redirect: true } },
    ],
    ["plugin", { capabilities: { ...getPlan().capabilities, plugins: true } }],
    ["tool use", { capabilities: { ...getPlan().capabilities, tools: true } }],
    [
      "shared history",
      { capabilities: { ...getPlan().capabilities, sharedHistory: true } },
    ],
    ["missing capability information", { capabilities: { fallback: false } }],
    ["no project", { projectId: "" }],
    ["unregistered provider profile", { dispatchProfileVersion: "" }],
  ] satisfies Array<[string, Partial<TrustedDispatchPlan>]>)(
    "fails before consumption for %s",
    async (_why, patch) => {
      const { state, policy, authority } = setup();
      state.resolved = { ...getPlan(), ...patch };
      expect(await policy.authorize(peer, requestId, grantId)).toEqual({
        state: "denied",
      });
      expect(authority.consumeIfCurrent).not.toHaveBeenCalled();
    },
  );

  it("blocks missing/invalid lookup and old authorization reused in a later turn", async () => {
    const { policy, authority, state } = setup();
    expect(await policy.authorize(peer, requestId, "")).toEqual({
      state: "denied",
    });
    expect(await policy.authorize(peer, requestId, "x".repeat(43))).toEqual({
      state: "denied",
    });
    expect(await policy.authorize(peer, "short", grantId)).toEqual({
      state: "denied",
    });
    expect(
      await policy.authorize(peer, "native-source-turn-02", grantId),
    ).toEqual({ state: "denied" });
    state.resolved = { ...getPlan(), requestId: "native-source-turn-02" };
    expect(
      await policy.authorize(peer, "native-source-turn-02", grantId),
    ).toEqual({ state: "denied" });
    state.resolved = null;
    expect(await policy.authorize(peer, requestId, grantId)).toEqual({
      state: "denied",
    });
    expect(state.spent).toBe(false);
    expect(authority.consumeIfCurrent).toHaveBeenCalledTimes(2);
  });

  it.each([
    { revoked: true },
    { now: 12 },
    { approved: false },
    { hasAcl: false },
    { hasSession: false },
    { active: null },
    { active: { ...getPlan(), dispatchProfileVersion: "v3" } },
    {
      active: {
        ...getPlan(),
        attachments: [
          { ...getPlan().attachments[0], sourceVersion: "rev-X" },
          getPlan().attachments[1],
        ],
      },
    },
  ])(
    "rechecks live permissions/versions in the store after resolving a plan",
    async (patch) => {
      const { state, policy, authority } = setup();
      authority.resolveDispatch.mockImplementationOnce(async () => {
        const snapshot = state.resolved;
        Object.assign(state, patch);
        return snapshot;
      });
      expect(await policy.authorize(peer, requestId, grantId)).toEqual({
        state: "denied",
      });
      expect(state.spent).toBe(false);
      expect(authority.consumeIfCurrent).toHaveBeenCalledTimes(1);
    },
  );

  it("does not grant on store outage or reveal internal error", async () => {
    const { policy, authority } = setup();
    authority.consumeIfCurrent.mockRejectedValueOnce(
      new Error("synthetic internal dependency error"),
    );
    expect(await policy.authorize(peer, requestId, grantId)).toEqual({
      state: "unavailable",
    });
    expect(authority.consumeIfCurrent).toHaveBeenCalledTimes(1);
    authority.resolveDispatch.mockRejectedValueOnce(
      new Error("synthetic resolver outage"),
    );
    expect(await policy.authorize(peer, requestId, grantId)).toEqual({
      state: "unavailable",
    });
    expect(authority.consumeIfCurrent).toHaveBeenCalledTimes(1);
  });
});
