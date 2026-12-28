'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ApiKeysTab } from './components/api-keys-tab';
import { BudgetsTab } from './components/budgets-tab';
import { IdentityTab } from './components/identity-tab';
import { PoliciesTab } from './components/policies-tab';
import { SiemTab } from './components/siem-tab';
import type { TabId } from './types';

const TABS: { id: TabId; label: string }[] = [
  { id: 'identity', label: 'SAML / SCIM' },
  { id: 'policies', label: 'OPA & DLP Policies' },
  { id: 'apikeys', label: 'API Key Rotation' },
  { id: 'siem', label: 'SIEM Export' },
  { id: 'budgets', label: 'Department Budgets' },
];

export function EnterprisePortalClient() {
  const [orgInput, setOrgInput] = useState('org-default');
  const [orgId, setOrgId] = useState('org-default');
  const [activeTab, setActiveTab] = useState<TabId>('identity');
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const notify = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    const trimmed = orgInput.trim();
    const t = setTimeout(() => {
      if (trimmed) setOrgId(trimmed);
    }, 300);
    return () => clearTimeout(t);
  }, [orgInput]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <div className="gx:bg-[var(--gx-bg)] gx:text-[var(--gx-text)] ">
      <div className="gx:space-y-8">
        <header className="gx:flex gx:flex-col gx:md:flex-row gx:md:items-center gx:md:justify-between gx:gap-4 gx:border-b gx:border-[var(--gx-border)] gx:pb-6">
          <div>
            <div className="gx:inline-flex gx:items-center gx:gap-2 gx:text-xs gx:uppercase gx:tracking-wider gx:text-[var(--good)] gx:font-medium gx:mb-1">
              <span className="gx:h-2 gx:w-2 gx:rounded-full gx:bg-[var(--good)]" />
              Enterprise Control Plane
            </div>
            <h1 className="gx:text-2xl gx:md:text-3xl gx:font-semibold gx:tracking-tight">
              Self-Service Enterprise Portal
            </h1>
            <p className="gx:text-sm gx:text-[var(--gx-muted)] gx:mt-1">
              Manage SAML/SCIM identity, OPA/DLP guardrails, scoped API key rotation, SIEM
              streaming, and departmental AI budgets.
            </p>
          </div>
          <div className="gx:flex gx:items-center gx:gap-3">
            <label htmlFor="enterprise-org-id" className="gx:text-xs gx:text-[var(--gx-muted)]">
              Organization
            </label>
            <input
              id="enterprise-org-id"
              value={orgInput}
              onChange={(e) => setOrgInput(e.target.value)}
              className="gx:bg-[var(--gx-surface-2)] gx:border gx:border-[var(--gx-border-strong)] gx:rounded-md gx:px-3 gx:py-1.5 gx:text-sm gx:text-[var(--gx-text)] gx:focus:outline-none gx:focus:border-[var(--good)]"
              placeholder="org-default"
            />
          </div>
        </header>

        {toast && (
          <div
            role="status"
            className={`gx:rounded-lg gx:border gx:px-4 gx:py-3 gx:text-sm ${
              toast.kind === 'ok'
                ? 'gx:border-[var(--good)] gx:bg-[var(--gx-accent-soft)] gx:text-[var(--good)]'
                : 'gx:border-[var(--gx-danger)] gx:bg-[var(--gx-hover)] gx:text-[var(--gx-danger)]'
            }`}
          >
            {toast.text}
          </div>
        )}

        <nav
          className="gx:flex gx:flex-wrap gx:gap-2 gx:border-b gx:border-[var(--gx-border)] gx:pb-3"
          aria-label="Enterprise sections"
        >
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`gx:px-4 gx:py-2 gx:rounded-lg gx:text-sm gx:font-medium gx:transition-colors ${
                activeTab === tab.id
                  ? 'gx:bg-[var(--gx-text)] gx:text-[var(--gx-bg)]'
                  : 'gx:bg-[var(--gx-surface-2)] gx:text-[var(--gx-text-2)] gx:hover:bg-[var(--gx-hover)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {activeTab === 'identity' && <IdentityTab key={orgId} orgId={orgId} notify={notify} />}
        {activeTab === 'policies' && <PoliciesTab key={orgId} orgId={orgId} notify={notify} />}
        {activeTab === 'apikeys' && <ApiKeysTab key={orgId} orgId={orgId} notify={notify} />}
        {activeTab === 'siem' && <SiemTab key={orgId} orgId={orgId} notify={notify} />}
        {activeTab === 'budgets' && <BudgetsTab key={orgId} orgId={orgId} notify={notify} />}
      </div>
    </div>
  );
}
