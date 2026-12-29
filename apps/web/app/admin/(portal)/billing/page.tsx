'use client';

import React, { useEffect, useState, useCallback } from 'react';

interface ModelSpendRow {
  model: string;
  request_count: number;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  usd_cost_micros: number;
  p50_ttft_ms: number;
  p95_ttft_ms: number;
  p95_tpot_ms: number;
}

interface TimeseriesPoint {
  hour: string;
  usd_cost_micros: number;
  total_tokens: number;
  request_count: number;
}

interface InvoiceRow {
  id: string;
  number: string | null;
  status: string | null;
  amountPaidCents: number;
  amountDueCents: number;
  currency: string;
  hostedInvoiceUrl: string | null;
  createdAt: string;
}

interface DashboardPayload {
  orgId: string;
  windowHours: number;
  summary: {
    totalCostUsd: number;
    totalCostMicros: number;
    totalRequests: number;
    totalTokens: number;
  };
  byModel: ModelSpendRow[];
  timeseries: TimeseriesPoint[];
  invoices: InvoiceRow[];
}

export default function OrgBillingSpendDashboardPage() {
  const [orgId, setOrgId] = useState('org-default');
  const [hours, setHours] = useState(24);
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/billing/org/${encodeURIComponent(orgId)}/dashboard?hours=${hours}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as DashboardPayload;
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load billing telemetry');
    } finally {
      setLoading(false);
    }
  }, [orgId, hours]);

  useEffect(() => {
    const immediate = setTimeout(() => {
      void fetchDashboard();
    }, 0);
    const timer = setInterval(() => {
      void fetchDashboard();
    }, 15_000);
    return () => {
      clearTimeout(immediate);
      clearInterval(timer);
    };
  }, [fetchDashboard]);

  const maxHourCost = Math.max(
    1,
    ...(data?.timeseries.map((p) => Number(p.usd_cost_micros || 0)) ?? [1]),
  );

  return (
    <div className="gx:bg-[var(--gx-bg)] gx:text-[var(--gx-text)] ">
      <div className="gx:space-y-8">
        <header className="gx:flex gx:flex-col gx:md:flex-row gx:md:items-center gx:md:justify-between gx:gap-4 gx:border-b gx:border-[var(--gx-border)] gx:pb-6">
          <div>
            <h1 className="gx:text-2xl gx:font-semibold gx:tracking-tight">
              Organization Billing &amp; Real-Time Spend
            </h1>
            <p className="gx:text-sm gx:text-[var(--gx-muted)] gx:mt-1">
              Double-Entry Ledger reconciliation, ClickHouse token/latency telemetry, and Stripe invoices.
            </p>
          </div>
          <div className="gx:flex gx:items-center gx:gap-3">
            <input
              value={orgId}
              onChange={(e) => setOrgId(e.target.value)}
              placeholder="Organization ID"
              className="gx:rounded-lg gx:bg-[var(--gx-surface-2)] gx:border gx:border-[var(--gx-border)] gx:px-3 gx:py-2 gx:text-sm gx:text-[var(--gx-text)] gx:focus:outline-none gx:focus:border-[var(--gx-border-strong)]"
            />
            <select
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
              className="gx:rounded-lg gx:bg-[var(--gx-surface-2)] gx:border gx:border-[var(--gx-border)] gx:px-3 gx:py-2 gx:text-sm gx:text-[var(--gx-text)]"
            >
              <option value={24}>Last 24h</option>
              <option value={168}>Last 7d</option>
              <option value={720}>Last 30d</option>
            </select>
            <button
              onClick={() => void fetchDashboard()}
              className="gx:rounded-lg gx:bg-[var(--gx-text)] gx:text-[var(--gx-bg)] gx:px-4 gx:py-2 gx:text-sm gx:font-medium gx:hover:bg-[var(--gx-text-2)] gx:transition"
            >
              Refresh
            </button>
          </div>
        </header>

        {error && (
          <div className="gx:rounded-xl gx:border gx:border-[var(--warn)] gx:bg-[var(--gx-hover)] gx:px-4 gx:py-3 gx:text-sm gx:text-[var(--warn)]">
            Telemetry backend unavailable ({error}). Ensure backend &amp; ClickHouse are running.
          </div>
        )}

        <section className="gx:grid gx:grid-cols-1 gx:sm:grid-cols-3 gx:gap-4">
          <div className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-5">
            <div className="gx:text-xs gx:uppercase gx:tracking-wider gx:text-[var(--gx-muted)]">Total Spend</div>
            <div className="gx:text-3xl gx:font-semibold gx:mt-2 gx:tabular-nums">
              ${(data?.summary.totalCostUsd ?? 0).toFixed(4)}
            </div>
            <div className="gx:text-xs gx:text-[var(--gx-muted)] gx:mt-1">
              Window: {hours}h &middot; Immutable Ledger Settled
            </div>
          </div>
          <div className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-5">
            <div className="gx:text-xs gx:uppercase gx:tracking-wider gx:text-[var(--gx-muted)]">Total Tokens</div>
            <div className="gx:text-3xl gx:font-semibold gx:mt-2 gx:tabular-nums">
              {(data?.summary.totalTokens ?? 0).toLocaleString()}
            </div>
            <div className="gx:text-xs gx:text-[var(--gx-muted)] gx:mt-1">Input + Output tokens (ClickHouse)</div>
          </div>
          <div className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-5">
            <div className="gx:text-xs gx:uppercase gx:tracking-wider gx:text-[var(--gx-muted)]">API Requests</div>
            <div className="gx:text-3xl gx:font-semibold gx:mt-2 gx:tabular-nums">
              {(data?.summary.totalRequests ?? 0).toLocaleString()}
            </div>
            <div className="gx:text-xs gx:text-[var(--gx-muted)] gx:mt-1">
              {loading ? 'Refreshing...' : 'Auto-refreshes every 15s'}
            </div>
          </div>
        </section>

        <section className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-6">
          <h2 className="gx:text-base gx:font-medium gx:mb-4">Hourly Spend Velocity</h2>
          {data && data.timeseries.length > 0 ? (
            <div className="gx:flex gx:items-end gx:gap-1.5 gx:h-36">
              {data.timeseries.map((pt) => {
                const heightPct = Math.max(4, Math.round((Number(pt.usd_cost_micros) / maxHourCost) * 100));
                return (
                  <div
                    key={pt.hour}
                    title={`${pt.hour}: $${(Number(pt.usd_cost_micros) / 1_000_000).toFixed(4)} (${pt.request_count} reqs)`}
                    className="gx:flex-1 gx:bg-[var(--good)] gx:hover:bg-[var(--good)] gx:rounded-t gx:transition-all"
                    style={{ height: `${heightPct}%` }}
                  />
                );
              })}
            </div>
          ) : (
            <div className="gx:text-sm gx:text-[var(--gx-muted)] gx:py-8 gx:text-center">
              No usage events recorded in this window yet.
            </div>
          )}
        </section>

        <section className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:overflow-hidden">
          <div className="gx:px-6 gx:py-4 gx:border-b gx:border-[var(--gx-border)]">
            <h2 className="gx:text-base gx:font-medium">Cost &amp; Latency Breakdown by Model</h2>
          </div>
          <div className="gx:overflow-x-auto">
            <table className="gx:w-full gx:text-sm gx:text-left">
              <thead className="gx:bg-[var(--gx-surface-2)] gx:text-[var(--gx-muted)] gx:text-xs gx:uppercase">
                <tr>
                  <th className="gx:px-6 gx:py-3">Model</th>
                  <th className="gx:px-6 gx:py-3 gx:text-right">Requests</th>
                  <th className="gx:px-6 gx:py-3 gx:text-right">Input / Output / Cached</th>
                  <th className="gx:px-6 gx:py-3 gx:text-right">P95 TTFT</th>
                  <th className="gx:px-6 gx:py-3 gx:text-right">P95 TPOT</th>
                  <th className="gx:px-6 gx:py-3 gx:text-right">USD Cost</th>
                </tr>
              </thead>
              <tbody className="gx:divide-y gx:divide-[var(--gx-border)]">
                {(data?.byModel ?? []).map((row) => (
                  <tr key={row.model} className="gx:hover:bg-[var(--gx-hover)]">
                    <td className="gx:px-6 gx:py-3 gx:font-mono gx:text-[var(--gx-text)]">{row.model}</td>
                    <td className="gx:px-6 gx:py-3 gx:text-right gx:tabular-nums">{Number(row.request_count).toLocaleString()}</td>
                    <td className="gx:px-6 gx:py-3 gx:text-right gx:tabular-nums gx:text-[var(--gx-muted)]">
                      {Number(row.input_tokens).toLocaleString()} / {Number(row.output_tokens).toLocaleString()} /{' '}
                      {Number(row.cached_tokens).toLocaleString()}
                    </td>
                    <td className="gx:px-6 gx:py-3 gx:text-right gx:tabular-nums">{row.p95_ttft_ms} ms</td>
                    <td className="gx:px-6 gx:py-3 gx:text-right gx:tabular-nums">{row.p95_tpot_ms} ms</td>
                    <td className="gx:px-6 gx:py-3 gx:text-right gx:tabular-nums gx:font-medium gx:text-[var(--good)]">
                      ${(Number(row.usd_cost_micros) / 1_000_000).toFixed(4)}
                    </td>
                  </tr>
                ))}
                {(!data || data.byModel.length === 0) && (
                  <tr>
                    <td colSpan={6} className="gx:px-6 gx:py-8 gx:text-center gx:text-[var(--gx-muted)]">
                      No model telemetry available.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
