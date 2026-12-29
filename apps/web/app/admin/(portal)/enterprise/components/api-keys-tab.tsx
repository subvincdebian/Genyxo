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
    <section className="gx:space-y-6">
      <form
        onSubmit={handleCreateApiKey}
        className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-6 gx:flex gx:flex-col gx:md:flex-row gx:gap-3 gx:items-end"
      >
        <div className="gx:flex-1 gx:w-full">
          <label className="gx:block gx:text-xs gx:text-[var(--gx-muted)] gx:mb-1">Key Label</label>
          <input
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            placeholder="e.g. EU-Central Inference Cluster"
            className="gx:w-full gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-sm"
          />
        </div>
        <div className="gx:flex gx:gap-2 gx:flex-wrap">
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
                className={`gx:px-2.5 gx:py-1.5 gx:rounded gx:text-xs gx:border ${
                  active
                    ? 'gx:border-[var(--good)] gx:bg-[var(--gx-accent-soft)] gx:text-[var(--good)]'
                    : 'gx:border-[var(--gx-border)] gx:bg-[var(--gx-bg)] gx:text-[var(--gx-muted)]'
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
          className="gx:rounded-lg gx:bg-[var(--good)] gx:hover:bg-[var(--good)] gx:text-[var(--gx-bg)] gx:font-medium gx:px-4 gx:py-2 gx:text-sm gx:whitespace-nowrap gx:disabled:opacity-50"
        >
          {createKeyMutation.isPending ? 'Issuing…' : 'Issue Scoped Key'}
        </button>
      </form>

      {revealedSecret && (
        <div className="gx:rounded-xl gx:border gx:border-[var(--warn)] gx:bg-[var(--gx-hover)] gx:p-4 gx:flex gx:flex-col gx:md:flex-row gx:md:items-center gx:justify-between gx:gap-3">
          <div>
            <div className="gx:text-xs gx:font-medium gx:text-[var(--warn)]">
              New API Key Secret (shown once):
            </div>
            <code className="gx:text-sm gx:text-[var(--warn)] gx:break-all">{revealedSecret}</code>
          </div>
          <button
            type="button"
            onClick={() => setRevealedSecret(null)}
            className="gx:text-xs gx:text-[var(--warn)] gx:underline"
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
        <div className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:overflow-hidden">
          <table className="gx:w-full gx:text-left gx:text-sm">
            <thead className="gx:bg-[var(--gx-bg)] gx:text-xs gx:uppercase gx:text-[var(--gx-muted)]">
              <tr>
                <th className="gx:px-4 gx:py-3">Name</th>
                <th className="gx:px-4 gx:py-3">Prefix</th>
                <th className="gx:px-4 gx:py-3">Scopes</th>
                <th className="gx:px-4 gx:py-3">Status</th>
                <th className="gx:px-4 gx:py-3 gx:text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="gx:divide-y gx:divide-[var(--gx-border)]">
              {apiKeys.map((k) => (
                <tr key={k.id}>
                  <td className="gx:px-4 gx:py-3 gx:font-medium">
                    {k.name}
                    <div className="gx:text-xs gx:text-[var(--gx-muted)]">
                      Created {k.createdAt} · Expires {k.expiresAt}
                    </div>
                  </td>
                  <td className="gx:px-4 gx:py-3 gx:font-mono gx:text-xs gx:text-[var(--gx-text-2)]">{k.prefix}</td>
                  <td className="gx:px-4 gx:py-3">
                    <div className="gx:flex gx:flex-wrap gx:gap-1">
                      {k.scopes.map((s) => (
                        <span
                          key={s}
                          className="gx:px-2 gx:py-0.5 gx:rounded gx:bg-[var(--gx-hover)] gx:text-[var(--gx-text-2)] gx:text-xs"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="gx:px-4 gx:py-3">
                    <span
                      className={`gx:px-2 gx:py-0.5 gx:rounded gx:text-xs gx:font-medium ${
                        k.status === 'active'
                          ? 'gx:bg-[var(--gx-accent-soft)] gx:text-[var(--good)]'
                          : 'gx:bg-[var(--gx-hover)] gx:text-[var(--gx-danger)]'
                      }`}
                    >
                      {k.status}
                    </span>
                  </td>
                  <td className="gx:px-4 gx:py-3 gx:text-right gx:space-x-2">
                    {k.status === 'active' && (
                      <>
                        <button
                          type="button"
                          disabled={rotateKeyMutation.isPending}
                          onClick={() => void handleRotateKey(k.id)}
                          className="gx:px-3 gx:py-1 gx:rounded gx:bg-[var(--gx-hover)] gx:hover:bg-[var(--gx-active)] gx:text-xs gx:disabled:opacity-50"
                        >
                          Rotate
                        </button>
                        <button
                          type="button"
                          disabled={revokeKeyMutation.isPending}
                          onClick={() => void handleRevokeKey(k.id)}
                          className="gx:px-3 gx:py-1 gx:rounded gx:bg-[var(--gx-hover)] gx:hover:bg-[var(--gx-hover)] gx:text-[var(--gx-danger)] gx:text-xs gx:disabled:opacity-50"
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
