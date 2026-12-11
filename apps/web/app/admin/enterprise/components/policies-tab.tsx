'use client';

import React, { useState } from 'react';
import {
  useEnterprisePoliciesQuery,
  useEnterpriseSettingsQuery,
  useSavePoliciesMutation,
  useSaveZdrAndDlpMutation,
} from '../hooks/use-enterprise-portal';
import {
  DEFAULT_ENTERPRISE_SETTINGS,
  type DlpMode,
  type NotifyFn,
  type PolicyRule,
} from '../types';
import { QueryEmptyState, QueryErrorState, QueryLoadingState } from './query-state-card';

interface PoliciesTabProps {
  orgId: string;
  notify: NotifyFn;
}

const DLP_DETECTORS = ['api_keys', 'credit_cards', 'ssn_pii', 'private_keys', 'emails'] as const;

export function PoliciesTab({ orgId, notify }: PoliciesTabProps) {
  const policiesQuery = useEnterprisePoliciesQuery(orgId);
  const settingsQuery = useEnterpriseSettingsQuery(orgId);
  const savePoliciesMutation = useSavePoliciesMutation(orgId);
  const saveZdrAndDlpMutation = useSaveZdrAndDlpMutation(orgId);

  const [newRuleResource, setNewRuleResource] = useState('');
  const [newRuleCondition, setNewRuleCondition] = useState('role != "ORG_ADMIN"');
  const [newRuleEffect, setNewRuleEffect] = useState<'ALLOW' | 'DENY'>('DENY');

  const [draftDlpMode, setDraftDlpMode] = useState<DlpMode | null>(null);
  const [draftDlpCategories, setDraftDlpCategories] = useState<string[] | null>(null);
  const [zdrEnabled, setZdrEnabled] = useState(true);

  const currentSettings = settingsQuery.data ?? DEFAULT_ENTERPRISE_SETTINGS;
  const dlpMode = draftDlpMode ?? currentSettings.dlpMode;
  const dlpCategories = draftDlpCategories ?? currentSettings.dlpCategories;
  const policies = policiesQuery.data ?? [];

  const handleSavePolicies = async (nextPolicies: PolicyRule[]) => {
    try {
      await savePoliciesMutation.mutateAsync(nextPolicies);
      notify('ok', 'OPA/MCP policy bundle synced to gateway.');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to save OPA/MCP policies.');
    }
  };

  const handleAddPolicy = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRuleResource.trim()) return;
    const next: PolicyRule[] = [
      ...policies,
      {
        id: `pol-${Date.now()}`,
        effect: newRuleEffect,
        resource: newRuleResource.trim(),
        action: 'invoke',
        condition: newRuleCondition.trim() || 'true',
        enabled: true,
      },
    ];
    setNewRuleResource('');
    void handleSavePolicies(next);
  };

  const handleSaveZdrAndDlp = async () => {
    try {
      await saveZdrAndDlpMutation.mutateAsync({
        zdrEnabled,
        settings: {
          ...currentSettings,
          dlpMode,
          dlpCategories,
        },
      });
      setDraftDlpMode(null);
      setDraftDlpCategories(null);
      notify('ok', `DLP (${dlpMode.toUpperCase()}) & ZDR (${zdrEnabled ? 'ON' : 'OFF'}) persisted.`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to save DLP & ZDR settings.');
    }
  };

  return (
    <section className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6 space-y-4">
          <h2 className="text-lg font-medium">Outbound DLP &amp; ZDR</h2>

          {settingsQuery.isLoading ? (
            <QueryLoadingState label="Loading DLP settings…" />
          ) : settingsQuery.isError ? (
            <QueryErrorState
              title="Failed to load DLP settings"
              error={settingsQuery.error}
              onRetry={() => void settingsQuery.refetch()}
              isRetrying={settingsQuery.isFetching}
            />
          ) : (
            <>
              <div>
                <label className="block text-xs text-zinc-400 mb-2">DLP Enforcement Mode</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['off', 'audit', 'mask', 'block'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDraftDlpMode(m)}
                      className={`px-3 py-2 rounded-lg text-xs font-medium uppercase border ${
                        dlpMode === m
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs text-zinc-400">Active Detectors</div>
                {DLP_DETECTORS.map((cat) => {
                  const checked = dlpCategories.includes(cat);
                  return (
                    <label key={cat} className="flex items-center gap-2 text-xs text-zinc-200">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setDraftDlpCategories(
                            checked
                              ? dlpCategories.filter((c) => c !== cat)
                              : [...dlpCategories, cat],
                          )
                        }
                      />
                      <code>{cat}</code>
                    </label>
                  );
                })}
              </div>

              <label className="flex items-center justify-between pt-2 border-t border-zinc-800 text-sm">
                <span>Zero Data Retention (ZDR)</span>
                <input
                  type="checkbox"
                  checked={zdrEnabled}
                  onChange={(e) => setZdrEnabled(e.target.checked)}
                />
              </label>

              <button
                type="button"
                onClick={() => void handleSaveZdrAndDlp()}
                disabled={saveZdrAndDlpMutation.isPending}
                className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-medium py-2 text-sm disabled:opacity-50"
              >
                {saveZdrAndDlpMutation.isPending ? 'Saving…' : 'Apply DLP & ZDR Policy'}
              </button>
            </>
          )}
        </div>

        <div className="lg:col-span-2 rounded-xl border border-zinc-800 bg-zinc-900/60 p-6 space-y-4">
          <h2 className="text-lg font-medium">OPA / MCP Tool-Call Policies</h2>
          <form onSubmit={handleAddPolicy} className="grid grid-cols-1 md:grid-cols-4 gap-2">
            <select
              value={newRuleEffect}
              onChange={(e) => setNewRuleEffect(e.target.value as 'ALLOW' | 'DENY')}
              className="bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-xs"
            >
              <option value="DENY">DENY</option>
              <option value="ALLOW">ALLOW</option>
            </select>
            <input
              value={newRuleResource}
              onChange={(e) => setNewRuleResource(e.target.value)}
              placeholder="mcp:github:delete_*"
              className="bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-xs"
            />
            <input
              value={newRuleCondition}
              onChange={(e) => setNewRuleCondition(e.target.value)}
              placeholder='role != "ORG_ADMIN"'
              className="bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={savePoliciesMutation.isPending || policiesQuery.isError}
              className="rounded-md bg-zinc-100 hover:bg-white text-zinc-950 font-medium text-xs px-3 py-2 disabled:opacity-50"
            >
              + Add Rule
            </button>
          </form>

          {policiesQuery.isLoading ? (
            <QueryLoadingState label="Loading OPA/MCP policies…" />
          ) : policiesQuery.isError ? (
            <QueryErrorState
              title="Failed to load OPA/MCP policies"
              error={policiesQuery.error}
              onRetry={() => void policiesQuery.refetch()}
              isRetrying={policiesQuery.isFetching}
            />
          ) : policies.length === 0 ? (
            <QueryEmptyState
              title="No OPA/MCP policies configured"
              description="Add a policy rule above to control tool-call access for this organization."
            />
          ) : (
            <div className="divide-y divide-zinc-800 border border-zinc-800 rounded-lg overflow-hidden">
              {policies.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-3 bg-zinc-950/70 px-4 py-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`px-2 py-0.5 rounded font-semibold ${
                        p.effect === 'DENY'
                          ? 'bg-red-500/20 text-red-300'
                          : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {p.effect}
                    </span>
                    <code className="text-zinc-100">{p.resource}</code>
                    <span className="text-zinc-400">when</span>
                    <code className="text-amber-300">{p.condition}</code>
                  </div>
                  <button
                    type="button"
                    disabled={savePoliciesMutation.isPending}
                    onClick={() =>
                      void handleSavePolicies(policies.filter((item) => item.id !== p.id))
                    }
                    className="text-zinc-400 hover:text-red-400 disabled:opacity-50"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
