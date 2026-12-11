'use client';

import React, { useState } from 'react';
import {
  useCreateApiKeyMutation,
  useEnterpriseApiKeysQuery,
  useRevokeApiKeyMutation,
  useRotateApiKeyMutation,
} from '../hooks/use-enterprise-portal';
import type { NotifyFn } from '../types';
import { QueryEmptyState, QueryErrorState, QueryLoadingState } from './query-state-card';

interface ApiKeysTabProps {
  orgId: string;
  notify: NotifyFn;
}

const AVAILABLE_SCOPES = ['chat:write', 'streams:read', 'realtime:write', 'admin:read'] as const;

export function ApiKeysTab({ orgId, notify }: ApiKeysTabProps) {
  const apiKeysQuery = useEnterpriseApiKeysQuery(orgId);
  const createKeyMutation = useCreateApiKeyMutation(orgId);
  const rotateKeyMutation = useRotateApiKeyMutation(orgId);
  const revokeKeyMutation = useRevokeApiKeyMutation(orgId);

  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(['chat:write', 'streams:read']);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);

  const apiKeys = apiKeysQuery.data ?? [];

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    try {
      const json = await createKeyMutation.mutateAsync({
        name: newKeyName.trim(),
        scopes: newKeyScopes,
      });
      setRevealedSecret(json.rawKey);
      setNewKeyName('');
      notify('ok', `API key "${json.apiKey.name}" created.`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to issue API key.');
    }
  };

  const handleRotateKey = async (id: string) => {
    try {
      const json = await rotateKeyMutation.mutateAsync(id);
      setRevealedSecret(json.rawKey);
      notify('ok', 'Key rotated atomically and old key revoked.');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to rotate API key.');
    }
  };

  const handleRevokeKey = async (id: string) => {
    try {
      await revokeKeyMutation.mutateAsync(id);
      notify('ok', 'API key immediately revoked across all gateway nodes.');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to revoke API key.');
    }
  };

  return (
    <section className="space-y-6">
      <form
        onSubmit={handleCreateApiKey}
        className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6 flex flex-col md:flex-row gap-3 items-end"
      >
        <div className="flex-1 w-full">
          <label className="block text-xs text-zinc-400 mb-1">Key Label</label>
          <input
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            placeholder="e.g. EU-Central Inference Cluster"
            className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-sm"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          {AVAILABLE_SCOPES.map((sc) => {
            const active = newKeyScopes.includes(sc);
            return (
              <button
                key={sc}
                type="button"
                onClick={() =>
                  setNewKeyScopes((prev) =>
                    active ? prev.filter((x) => x !== sc) : [...prev, sc],
                  )
                }
                className={`px-2.5 py-1.5 rounded text-xs border ${
                  active
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-400'
                }`}
              >
                {sc}
              </button>
            );
          })}
        </div>
        <button
          type="submit"
          disabled={createKeyMutation.isPending}
          className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-medium px-4 py-2 text-sm whitespace-nowrap disabled:opacity-50"
        >
          {createKeyMutation.isPending ? 'Issuing…' : 'Issue Scoped Key'}
        </button>
      </form>

      {revealedSecret && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-amber-300">
              New API Key Secret (shown once):
            </div>
            <code className="text-sm text-amber-100 break-all">{revealedSecret}</code>
          </div>
          <button
            type="button"
            onClick={() => setRevealedSecret(null)}
            className="text-xs text-amber-200 underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {apiKeysQuery.isLoading ? (
        <QueryLoadingState label="Loading API keys…" />
      ) : apiKeysQuery.isError ? (
        <QueryErrorState
          title="Failed to load API keys"
          error={apiKeysQuery.error}
          onRetry={() => void apiKeysQuery.refetch()}
          isRetrying={apiKeysQuery.isFetching}
        />
      ) : apiKeys.length === 0 ? (
        <QueryEmptyState
          title="No API keys issued"
          description="Issue a scoped API key above to authenticate workloads against the Genyxo gateway."
        />
      ) : (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-950 text-xs uppercase text-zinc-400">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Prefix</th>
                <th className="px-4 py-3">Scopes</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {apiKeys.map((k) => (
                <tr key={k.id}>
                  <td className="px-4 py-3 font-medium">
                    {k.name}
                    <div className="text-xs text-zinc-500">
                      Created {k.createdAt} · Expires {k.expiresAt}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-300">{k.prefix}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {k.scopes.map((s) => (
                        <span
                          key={s}
                          className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 text-xs"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-medium ${
                        k.status === 'active'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-red-500/20 text-red-300'
                      }`}
                    >
                      {k.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    {k.status === 'active' && (
                      <>
                        <button
                          type="button"
                          disabled={rotateKeyMutation.isPending}
                          onClick={() => void handleRotateKey(k.id)}
                          className="px-3 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-xs disabled:opacity-50"
                        >
                          Rotate
                        </button>
                        <button
                          type="button"
                          disabled={revokeKeyMutation.isPending}
                          onClick={() => void handleRevokeKey(k.id)}
                          className="px-3 py-1 rounded bg-red-500/20 hover:bg-red-500/30 text-red-300 text-xs disabled:opacity-50"
                        >
                          Revoke
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
