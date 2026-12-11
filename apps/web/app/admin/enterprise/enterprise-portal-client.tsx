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
    <main className="min-h-screen bg-zinc-950 text-zinc-100 p-6 md:p-10">
      <div className="max-w-7xl mx-auto space-y-8">
        <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-zinc-800 pb-6">
          <div>
            <div className="inline-flex items-center gap-2 text-xs uppercase tracking-wider text-emerald-400 font-medium mb-1">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Enterprise Control Plane
            </div>
            <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">
              Self-Service Enterprise Portal
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Manage SAML/SCIM identity, OPA/DLP guardrails, scoped API key rotation, SIEM
              streaming, and departmental AI budgets.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label htmlFor="enterprise-org-id" className="text-xs text-zinc-400">
              Organization
            </label>
            <input
              id="enterprise-org-id"
              value={orgInput}
              onChange={(e) => setOrgInput(e.target.value)}
              className="bg-zinc-900 border border-zinc-700 rounded-md px-3 py-1.5 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
              placeholder="org-default"
            />
          </div>
        </header>

        {toast && (
          <div
            role="status"
            className={`rounded-lg border px-4 py-3 text-sm ${
              toast.kind === 'ok'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : 'border-red-500/40 bg-red-500/10 text-red-200'
            }`}
          >
            {toast.text}
          </div>
        )}

        <nav
          className="flex flex-wrap gap-2 border-b border-zinc-800 pb-3"
          aria-label="Enterprise sections"
        >
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                activeTab === tab.id
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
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
    </main>
  );
}
