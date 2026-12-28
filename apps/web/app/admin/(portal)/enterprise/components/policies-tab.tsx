'use client';

import React, { useState } from 'react';
import {
  useEnterprisePoliciesQuery,
  useEnterpriseSettingsQuery,
  useSavePoliciesMutation,
  useSaveEnterpriseSettingsMutation,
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
  const saveSettingsMutation = useSaveEnterpriseSettingsMutation(orgId);

  const [newRuleResource, setNewRuleResource] = useState('');
  const [newRuleCondition, setNewRuleCondition] = useState('role != "ORG_ADMIN"');
  const [newRuleEffect, setNewRuleEffect] = useState<'ALLOW' | 'DENY'>('DENY');

  const [draftDlpMode, setDraftDlpMode] = useState<DlpMode | null>(null);
  const [draftDlpCategories, setDraftDlpCategories] = useState<string[] | null>(null);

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

  const handleSaveDlp = async () => {
    try {
      await saveSettingsMutation.mutateAsync({
        ...currentSettings,
        dlpMode,
        dlpCategories,
      });
      setDraftDlpMode(null);
      setDraftDlpCategories(null);
      notify('ok', `DLP (${dlpMode.toUpperCase()}) saved.`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to save DLP settings.');
    }
  };

  return (
    <section className="gx:space-y-6">
      <div className="gx:grid gx:grid-cols-1 gx:lg:grid-cols-3 gx:gap-6">
        <div className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-6 gx:space-y-4">
          <h2 className="gx:text-lg gx:font-medium">Outbound DLP</h2>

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
                <label className="gx:block gx:text-xs gx:text-[var(--gx-muted)] gx:mb-2">DLP Enforcement Mode</label>
                <div className="gx:grid gx:grid-cols-2 gx:gap-2">
                  {(['off', 'audit', 'mask', 'block'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDraftDlpMode(m)}
                      className={`gx:px-3 gx:py-2 gx:rounded-lg gx:text-xs gx:font-medium gx:uppercase gx:border ${
                        dlpMode === m
                          ? 'gx:border-[var(--good)] gx:bg-[var(--gx-accent-soft)] gx:text-[var(--good)]'
                          : 'gx:border-[var(--gx-border)] gx:bg-[var(--gx-bg)] gx:text-[var(--gx-muted)]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="gx:space-y-2">
                <div className="gx:text-xs gx:text-[var(--gx-muted)]">Active Detectors</div>
                {DLP_DETECTORS.map((cat) => {
                  const checked = dlpCategories.includes(cat);
                  return (
                    <label key={cat} className="gx:flex gx:items-center gx:gap-2 gx:text-xs gx:text-[var(--gx-text)]">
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

              <button
                type="button"
                onClick={() => void handleSaveDlp()}
                disabled={saveSettingsMutation.isPending}
                className="gx:w-full gx:rounded-lg gx:bg-[var(--good)] gx:hover:bg-[var(--good)] gx:text-[var(--gx-bg)] gx:font-medium gx:py-2 gx:text-sm gx:disabled:opacity-50"
              >
                {saveSettingsMutation.isPending ? 'Saving…' : 'Apply DLP policy'}
              </button>
            </>
          )}
        </div>

        <div className="gx:lg:col-span-2 gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-6 gx:space-y-4">
          <h2 className="gx:text-lg gx:font-medium">OPA / MCP Tool-Call Policies</h2>
          <form onSubmit={handleAddPolicy} className="gx:grid gx:grid-cols-1 gx:md:grid-cols-4 gx:gap-2">
            <select
              value={newRuleEffect}
              onChange={(e) => setNewRuleEffect(e.target.value as 'ALLOW' | 'DENY')}
              className="gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-xs"
            >
              <option value="DENY">DENY</option>
              <option value="ALLOW">ALLOW</option>
            </select>
            <input
              value={newRuleResource}
              onChange={(e) => setNewRuleResource(e.target.value)}
              placeholder="mcp:github:delete_*"
              className="gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-xs"
            />
            <input
              value={newRuleCondition}
              onChange={(e) => setNewRuleCondition(e.target.value)}
              placeholder='role != "ORG_ADMIN"'
              className="gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-xs"
            />
            <button
              type="submit"
              disabled={savePoliciesMutation.isPending || policiesQuery.isError}
              className="gx:rounded-md gx:bg-[var(--gx-text)] gx:hover:bg-white gx:text-[var(--gx-bg)] gx:font-medium gx:text-xs gx:px-3 gx:py-2 gx:disabled:opacity-50"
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
            <div className="gx:divide-y gx:divide-[var(--gx-border)] gx:border gx:border-[var(--gx-border)] gx:rounded-lg gx:overflow-hidden">
              {policies.map((p) => (
                <div
                  key={p.id}
                  className="gx:flex gx:flex-wrap gx:items-center gx:justify-between gx:gap-3 gx:bg-[var(--gx-bg)] gx:px-4 gx:py-3 gx:text-xs"
                >
                  <div className="gx:flex gx:items-center gx:gap-3">
                    <span
                      className={`gx:px-2 gx:py-0.5 gx:rounded gx:font-semibold ${
                        p.effect === 'DENY'
                          ? 'gx:bg-[var(--gx-hover)] gx:text-[var(--gx-danger)]'
                          : 'gx:bg-[var(--gx-accent-soft)] gx:text-[var(--good)]'
                      }`}
                    >
                      {p.effect}
                    </span>
                    <code className="gx:text-[var(--gx-text)]">{p.resource}</code>
                    <span className="gx:text-[var(--gx-muted)]">when</span>
                    <code className="gx:text-[var(--warn)]">{p.condition}</code>
                  </div>
                  <button
                    type="button"
                    disabled={savePoliciesMutation.isPending}
                    onClick={() =>
                      void handleSavePolicies(policies.filter((item) => item.id !== p.id))
                    }
                    className="gx:text-[var(--gx-muted)] gx:hover:text-[var(--gx-danger)] gx:disabled:opacity-50"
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
