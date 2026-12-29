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
    <section className="gx:space-y-6">
      <div className="gx:grid gx:grid-cols-1 gx:md:grid-cols-3 gx:gap-4">
        <div className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-5">
          <div className="gx:text-xs gx:text-[var(--gx-muted)]">Total Monthly Allocation</div>
          <div className="gx:text-2xl gx:font-semibold gx:mt-1">${totalBudget.toLocaleString()}</div>
        </div>
        <div className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-5">
          <div className="gx:text-xs gx:text-[var(--gx-muted)]">Current Month Spend</div>
          <div className="gx:text-2xl gx:font-semibold gx:mt-1 gx:text-[var(--good)]">
            ${totalSpend.toLocaleString()}
          </div>
        </div>
        <div className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-5">
          <div className="gx:text-xs gx:text-[var(--gx-muted)]">Overall Utilization</div>
          <div className="gx:text-2xl gx:font-semibold gx:mt-1">
            {totalBudget > 0 ? Math.round((totalSpend / totalBudget) * 100) : 0}%
          </div>
        </div>
      </div>

      <form
        onSubmit={handleAddDepartmentBudget}
        className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-5 gx:flex gx:flex-col gx:md:flex-row gx:gap-3 gx:items-end"
      >
        <div className="gx:flex-1 gx:w-full">
          <label className="gx:block gx:text-xs gx:text-[var(--gx-muted)] gx:mb-1">Department Name</label>
          <input
            value={newDeptName}
            onChange={(e) => setNewDeptName(e.target.value)}
            placeholder="e.g. Security Research"
            className="gx:w-full gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-sm"
          />
        </div>
        <div className="gx:w-full gx:md:w-48">
          <label className="gx:block gx:text-xs gx:text-[var(--gx-muted)] gx:mb-1">Monthly Limit (USD)</label>
          <input
            type="number"
            min={100}
            step={100}
            value={newDeptLimit}
            onChange={(e) => setNewDeptLimit(Number(e.target.value))}
            className="gx:w-full gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={saveSettingsMutation.isPending}
          className="gx:rounded-lg gx:bg-[var(--good)] gx:hover:bg-[var(--good)] gx:text-[var(--gx-bg)] gx:font-medium gx:px-4 gx:py-2 gx:text-sm gx:disabled:opacity-50"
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
        <div className="gx:grid gx:grid-cols-1 gx:md:grid-cols-2 gx:lg:grid-cols-3 gx:gap-4">
          {budgets.map((b) => {
            const pct = Math.min(
              100,
              Math.round((b.currentSpendUsd / Math.max(1, b.monthlyLimitUsd)) * 100),
            );
            const warn = pct >= b.alertThresholdPct;
            return (
              <div
                key={b.id}
                className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-5 gx:space-y-3"
              >
                <div className="gx:flex gx:items-center gx:justify-between">
                  <h3 className="gx:font-medium">{b.department}</h3>
                  <span
                    className={`gx:text-xs gx:px-2 gx:py-0.5 gx:rounded ${
                      b.hardCap
                        ? 'gx:bg-[var(--gx-hover)] gx:text-[var(--warn)]'
                        : 'gx:bg-[var(--gx-hover)] gx:text-[var(--gx-muted)]'
                    }`}
                  >
                    {b.hardCap ? 'Hard Cap' : 'Soft Alert'}
                  </span>
                </div>
                <div className="gx:text-sm gx:text-[var(--gx-text-2)]">
                  ${b.currentSpendUsd.toLocaleString()}{' '}
                  <span className="gx:text-[var(--gx-muted)]">/ ${b.monthlyLimitUsd.toLocaleString()}</span>
                </div>
                <div className="gx:h-2 gx:rounded-full gx:bg-[var(--gx-hover)] gx:overflow-hidden">
                  <div
                    className={`gx:h-full gx:rounded-full ${warn ? 'gx:bg-[var(--gx-hover)]' : 'gx:bg-[var(--good)]'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="gx:flex gx:justify-between gx:text-xs gx:text-[var(--gx-muted)]">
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
