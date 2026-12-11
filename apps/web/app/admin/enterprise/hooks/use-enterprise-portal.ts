'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DEFAULT_ENTERPRISE_SETTINGS,
  DEFAULT_SIEM_CONFIG,
  type DepartmentBudget,
  type DlpMode,
  type EnterpriseApiKey,
  type EnterpriseSettings,
  type PolicyRule,
  type SiemConfig,
} from '../types';

export const enterpriseKeys = {
  all: (orgId: string) => ['enterprise', orgId] as const,
  policies: (orgId: string) => ['enterprise', orgId, 'policies'] as const,
  settings: (orgId: string) => ['enterprise', orgId, 'settings'] as const,
  apiKeys: (orgId: string) => ['enterprise', orgId, 'api-keys'] as const,
};

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string; error?: string };
    if (typeof body.message === 'string' && body.message.trim()) return body.message;
    if (typeof body.error === 'string' && body.error.trim()) return body.error;
  } catch {
    // ignore non-JSON error bodies
  }
  return `${fallback} (HTTP ${res.status})`;
}

async function fetchPolicies(orgId: string): Promise<PolicyRule[]> {
  const res = await fetch(`/api/organizations/${encodeURIComponent(orgId)}/mcp-policies`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Failed to load OPA/MCP policies'));
  }
  const data = (await res.json()) as { policies?: PolicyRule[] };
  return Array.isArray(data.policies) ? data.policies : [];
}

async function fetchEnterpriseSettings(orgId: string): Promise<EnterpriseSettings> {
  const res = await fetch(`/api/organizations/${encodeURIComponent(orgId)}/enterprise/settings`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Failed to load enterprise settings'));
  }
  const data = (await res.json()) as {
    settings?: {
      dlpMode?: DlpMode;
      dlpCategories?: string[];
      siem?: Partial<SiemConfig>;
      budgets?: DepartmentBudget[];
    } | null;
  };
  const s = data.settings;
  if (!s) return DEFAULT_ENTERPRISE_SETTINGS;
  return {
    dlpMode: s.dlpMode ?? DEFAULT_ENTERPRISE_SETTINGS.dlpMode,
    dlpCategories: Array.isArray(s.dlpCategories)
      ? s.dlpCategories
      : DEFAULT_ENTERPRISE_SETTINGS.dlpCategories,
    siem: s.siem ? { ...DEFAULT_SIEM_CONFIG, ...s.siem } : DEFAULT_SIEM_CONFIG,
    budgets: Array.isArray(s.budgets) ? s.budgets : [],
  };
}

interface RawApiKeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  createdAt?: string;
  expiresAt?: string | null;
  revokedAt?: string | null;
}

async function fetchApiKeys(orgId: string): Promise<EnterpriseApiKey[]> {
  const res = await fetch(`/api/organizations/${encodeURIComponent(orgId)}/api-keys`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Failed to load API keys'));
  }
  const rows = (await res.json()) as RawApiKeyRow[];
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    prefix: r.keyPrefix,
    scopes: r.scopes ?? [],
    createdAt: (r.createdAt ?? '').slice(0, 10) || '—',
    lastUsedAt: 'Active',
    expiresAt: r.expiresAt ? r.expiresAt.slice(0, 10) : 'Never',
    status: r.revokedAt ? 'revoked' : 'active',
  }));
}

export function useEnterprisePoliciesQuery(orgId: string) {
  return useQuery({
    queryKey: enterpriseKeys.policies(orgId),
    queryFn: () => fetchPolicies(orgId),
    enabled: Boolean(orgId.trim()),
    retry: 1,
  });
}

export function useEnterpriseSettingsQuery(orgId: string) {
  return useQuery({
    queryKey: enterpriseKeys.settings(orgId),
    queryFn: () => fetchEnterpriseSettings(orgId),
    enabled: Boolean(orgId.trim()),
    retry: 1,
  });
}

export function useEnterpriseApiKeysQuery(orgId: string) {
  return useQuery({
    queryKey: enterpriseKeys.apiKeys(orgId),
    queryFn: () => fetchApiKeys(orgId),
    enabled: Boolean(orgId.trim()),
    retry: 1,
  });
}

export interface SaveSsoPayload {
  provider: 'SAML' | 'OIDC';
  domain: string;
  idpEntityId?: string;
  idpSsoUrl?: string;
  idpCertificate?: string;
  oidcIssuer?: string;
  oidcClientId?: string;
}

export function useSaveSsoMutation(orgId: string) {
  return useMutation({
    mutationFn: async (payload: SaveSsoPayload) => {
      const res = await fetch(`/api/organizations/${encodeURIComponent(orgId)}/sso/connections`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(await parseErrorMessage(res, 'Failed to save SSO connection'));
      }
      return res.json();
    },
  });
}

export function useGenerateScimTokenMutation(orgId: string) {
  return useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/organizations/${encodeURIComponent(orgId)}/scim/tokens`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `SCIM-${new Date().toISOString().slice(0, 10)}` }),
      });
      if (!res.ok) {
        throw new Error(await parseErrorMessage(res, 'Failed to generate SCIM token'));
      }
      const json = (await res.json()) as { token?: string };
      if (!json.token) {
        throw new Error('Server did not return a SCIM bearer token');
      }
      return json.token;
    },
  });
}

export function useSavePoliciesMutation(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (policies: PolicyRule[]) => {
      const res = await fetch(`/api/organizations/${encodeURIComponent(orgId)}/mcp-policies`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ policies }),
      });
      if (!res.ok) {
        throw new Error(await parseErrorMessage(res, 'Failed to save OPA/MCP policies'));
      }
      return policies;
    },
    onSuccess: (policies) => {
      queryClient.setQueryData(enterpriseKeys.policies(orgId), policies);
    },
  });
}

export function useSaveEnterpriseSettingsMutation(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (settings: EnterpriseSettings) => {
      const res = await fetch(`/api/organizations/${encodeURIComponent(orgId)}/enterprise/settings`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings }),
      });
      if (!res.ok) {
        throw new Error(await parseErrorMessage(res, 'Failed to persist enterprise settings'));
      }
      return settings;
    },
    onSuccess: (settings) => {
      queryClient.setQueryData(enterpriseKeys.settings(orgId), settings);
    },
  });
}

export function useSaveZdrAndDlpMutation(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { zdrEnabled: boolean; settings: EnterpriseSettings }) => {
      const [zdrRes, settingsRes] = await Promise.all([
        fetch(`/api/organizations/${encodeURIComponent(orgId)}/compliance/zdr`, {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ zdrEnabled: params.zdrEnabled }),
        }),
        fetch(`/api/organizations/${encodeURIComponent(orgId)}/enterprise/settings`, {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ settings: params.settings }),
        }),
      ]);
      if (!zdrRes.ok) {
        throw new Error(await parseErrorMessage(zdrRes, 'Failed to update ZDR compliance setting'));
      }
      if (!settingsRes.ok) {
        throw new Error(await parseErrorMessage(settingsRes, 'Failed to persist DLP settings'));
      }
      return params.settings;
    },
    onSuccess: (settings) => {
      queryClient.setQueryData(enterpriseKeys.settings(orgId), settings);
    },
  });
}

interface ApiKeySecretResponse {
  apiKey: { id: string; name: string; keyPrefix: string; scopes: string[] };
  rawKey: string;
}

export function useCreateApiKeyMutation(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { name: string; scopes: string[] }) => {
      const res = await fetch(`/api/organizations/${encodeURIComponent(orgId)}/api-keys`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      if (!res.ok) {
        throw new Error(await parseErrorMessage(res, 'Failed to issue API key'));
      }
      return (await res.json()) as ApiKeySecretResponse;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: enterpriseKeys.apiKeys(orgId) });
    },
  });
}

export function useRotateApiKeyMutation(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (keyId: string) => {
      const res = await fetch(
        `/api/organizations/${encodeURIComponent(orgId)}/api-keys/${encodeURIComponent(keyId)}/rotate`,
        { method: 'POST', credentials: 'include' },
      );
      if (!res.ok) {
        throw new Error(await parseErrorMessage(res, 'Failed to rotate API key'));
      }
      return (await res.json()) as ApiKeySecretResponse;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: enterpriseKeys.apiKeys(orgId) });
    },
  });
}

export function useRevokeApiKeyMutation(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (keyId: string) => {
      const res = await fetch(
        `/api/organizations/${encodeURIComponent(orgId)}/api-keys/${encodeURIComponent(keyId)}`,
        { method: 'DELETE', credentials: 'include' },
      );
      if (!res.ok) {
        throw new Error(await parseErrorMessage(res, 'Failed to revoke API key'));
      }
      return keyId;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: enterpriseKeys.apiKeys(orgId) });
    },
  });
}
