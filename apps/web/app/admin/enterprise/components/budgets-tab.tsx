'use client';

import React, { useState } from 'react';
import {
  useEnterpriseSettingsQuery,
  useSaveEnterpriseSettingsMutation,
} from '../hooks/use-enterprise-portal';
import {
  DEFAULT_ENTERPRISE_SETTINGS,
  type DepartmentBudget,
  type NotifyFn,
} from '../types';
import { QueryEmptyState, QueryErrorState, QueryLoadingState } from './query-state-card';

interface BudgetsTabProps {
  orgId: string;
  notify: NotifyFn;
}

export function BudgetsTab({ orgId, notify }: BudgetsTabProps) {
  const settingsQuery = useEnterpriseSettingsQuery(orgId);
  const saveSettingsMutation = useSaveEnterpriseSettingsMutation(orgId);

  const [newDeptName, setNewDeptName] = useState('');
  const [newDeptLimit, setNewDeptLimit] = useState(5000);

  const currentSettings = settingsQuery.data ?? DEFAULT_ENTERPRISE_SETTINGS;
  const budgets = currentSettings.budgets;

  const totalBudget = budgets.reduce((acc, b) => acc + b.monthlyLimitUsd, 0);
  const totalSpend = budgets.reduce((acc, b) => acc + b.currentSpendUsd, 0);

  const handleAddDepartmentBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const deptName = newDeptName.trim();
    if (!deptName) return;

    const nextBudgets: DepartmentBudget[] = [
      ...budgets,
      {
        id: `dept-${Date.now()}`,
        department: deptName,
        monthlyLimitUsd: Number(newDeptLimit) || 5000,
        currentSpendUsd: 0,
        alertThresholdPct: 80,
        hardCap: true,
        rpmLimit: 500,
        tpmLimit: 500_000,
      },
    ];

    try {
      await saveSettingsMutation.mutateAsync({
        ...currentSettings,
        budgets: nextBudgets,
      });
      setNewDeptName('');
      notify('ok', `Budget quota persisted for ${deptName}.`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to save department budget.');
    }
  };

  if (settingsQuery.isLoading) {
    return <QueryLoadingState label="Loading department budgets…" />;
  }

  if (settingsQuery.isError) {
    return (
      <QueryErrorState
        title="Failed to load department budgets"
        error={settingsQuery.error}
        onRetry={() => void settingsQuery.refetch()}
        isRetrying={settingsQuery.isFetching}
      />
    );
  }

  return (
    <section className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
          <div className="text-xs text-zinc-400">Total Monthly Allocation</div>
          <div className="text-2xl font-semibold mt-1">${totalBudget.toLocaleString()}</div>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
          <div className="text-xs text-zinc-400">Current Month Spend</div>
          <div className="text-2xl font-semibold mt-1 text-emerald-400">
            ${totalSpend.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
          <div className="text-xs text-zinc-400">Overall Utilization</div>
          <div className="text-2xl font-semibold mt-1">
            {totalBudget > 0 ? Math.round((totalSpend / totalBudget) * 100) : 0}%
          </div>
        </div>
      </div>

      <form
        onSubmit={handleAddDepartmentBudget}
        className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 flex flex-col md:flex-row gap-3 items-end"
      >
        <div className="flex-1 w-full">
          <label className="block text-xs text-zinc-400 mb-1">Department Name</label>
          <input
            value={newDeptName}
            onChange={(e) => setNewDeptName(e.target.value)}
            placeholder="e.g. Security Research"
            className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-sm"
          />
        </div>
        <div className="w-full md:w-48">
          <label className="block text-xs text-zinc-400 mb-1">Monthly Limit (USD)</label>
          <input
            type="number"
            min={100}
            step={100}
            value={newDeptLimit}
            onChange={(e) => setNewDeptLimit(Number(e.target.value))}
            className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={saveSettingsMutation.isPending}
          className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-medium px-4 py-2 text-sm disabled:opacity-50"
        >
          {saveSettingsMutation.isPending ? 'Saving…' : '+ Add Department'}
        </button>
      </form>

      {budgets.length === 0 ? (
        <QueryEmptyState
          title="No departmental budgets configured"
          description="Add a department above to enforce monthly spend caps and RPM/TPM quotas."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {budgets.map((b) => {
            const pct = Math.min(
              100,
              Math.round((b.currentSpendUsd / Math.max(1, b.monthlyLimitUsd)) * 100),
            );
            const warn = pct >= b.alertThresholdPct;
            return (
              <div
                key={b.id}
                className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-medium">{b.department}</h3>
                  <span
                    className={`text-xs px-2 py-0.5 rounded ${
                      b.hardCap
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {b.hardCap ? 'Hard Cap' : 'Soft Alert'}
                  </span>
                </div>
                <div className="text-sm text-zinc-300">
                  ${b.currentSpendUsd.toLocaleString()}{' '}
                  <span className="text-zinc-500">/ ${b.monthlyLimitUsd.toLocaleString()}</span>
                </div>
                <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${warn ? 'bg-amber-400' : 'bg-emerald-400'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-zinc-400">
                  <span>
                    {pct}% used (alert @ {b.alertThresholdPct}%)
                  </span>
                  <span>
                    {b.rpmLimit} RPM · {(b.tpmLimit / 1000).toFixed(0)}k TPM
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
