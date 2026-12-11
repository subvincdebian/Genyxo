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
    <main className="min-h-screen bg-zinc-950 text-zinc-100 p-6 md:p-10">
      <div className="max-w-7xl mx-auto space-y-8">
        <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-zinc-800 pb-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Organization Billing &amp; Real-Time Spend
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Double-Entry Ledger reconciliation, ClickHouse token/latency telemetry, and Stripe invoices.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <input
              value={orgId}
              onChange={(e) => setOrgId(e.target.value)}
              placeholder="Organization ID"
              className="rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-zinc-600"
            />
            <select
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
              className="rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-2 text-sm text-zinc-100"
            >
              <option value={24}>Last 24h</option>
              <option value={168}>Last 7d</option>
              <option value={720}>Last 30d</option>
            </select>
            <button
              onClick={() => void fetchDashboard()}
              className="rounded-lg bg-zinc-100 text-zinc-950 px-4 py-2 text-sm font-medium hover:bg-zinc-200 transition"
            >
              Refresh
            </button>
          </div>
        </header>

        {error && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
            Telemetry backend unavailable ({error}). Ensure backend &amp; ClickHouse are running.
          </div>
        )}

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
            <div className="text-xs uppercase tracking-wider text-zinc-400">Total Spend</div>
            <div className="text-3xl font-semibold mt-2 tabular-nums">
              ${(data?.summary.totalCostUsd ?? 0).toFixed(4)}
            </div>
            <div className="text-xs text-zinc-500 mt-1">
              Window: {hours}h &middot; Immutable Ledger Settled
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
            <div className="text-xs uppercase tracking-wider text-zinc-400">Total Tokens</div>
            <div className="text-3xl font-semibold mt-2 tabular-nums">
              {(data?.summary.totalTokens ?? 0).toLocaleString()}
            </div>
            <div className="text-xs text-zinc-500 mt-1">Input + Output tokens (ClickHouse)</div>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
            <div className="text-xs uppercase tracking-wider text-zinc-400">API Requests</div>
            <div className="text-3xl font-semibold mt-2 tabular-nums">
              {(data?.summary.totalRequests ?? 0).toLocaleString()}
            </div>
            <div className="text-xs text-zinc-500 mt-1">
              {loading ? 'Refreshing...' : 'Auto-refreshes every 15s'}
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
          <h2 className="text-base font-medium mb-4">Hourly Spend Velocity</h2>
          {data && data.timeseries.length > 0 ? (
            <div className="flex items-end gap-1.5 h-36">
              {data.timeseries.map((pt) => {
                const heightPct = Math.max(4, Math.round((Number(pt.usd_cost_micros) / maxHourCost) * 100));
                return (
                  <div
                    key={pt.hour}
                    title={`${pt.hour}: $${(Number(pt.usd_cost_micros) / 1_000_000).toFixed(4)} (${pt.request_count} reqs)`}
                    className="flex-1 bg-emerald-500/80 hover:bg-emerald-400 rounded-t transition-all"
                    style={{ height: `${heightPct}%` }}
                  />
                );
              })}
            </div>
          ) : (
            <div className="text-sm text-zinc-500 py-8 text-center">
              No usage events recorded in this window yet.
            </div>
          )}
        </section>

        <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 overflow-hidden">
          <div className="px-6 py-4 border-b border-zinc-800">
            <h2 className="text-base font-medium">Cost &amp; Latency Breakdown by Model</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-zinc-900 text-zinc-400 text-xs uppercase">
                <tr>
                  <th className="px-6 py-3">Model</th>
                  <th className="px-6 py-3 text-right">Requests</th>
                  <th className="px-6 py-3 text-right">Input / Output / Cached</th>
                  <th className="px-6 py-3 text-right">P95 TTFT</th>
                  <th className="px-6 py-3 text-right">P95 TPOT</th>
                  <th className="px-6 py-3 text-right">USD Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {(data?.byModel ?? []).map((row) => (
                  <tr key={row.model} className="hover:bg-zinc-800/40">
                    <td className="px-6 py-3 font-mono text-zinc-200">{row.model}</td>
                    <td className="px-6 py-3 text-right tabular-nums">{Number(row.request_count).toLocaleString()}</td>
                    <td className="px-6 py-3 text-right tabular-nums text-zinc-400">
                      {Number(row.input_tokens).toLocaleString()} / {Number(row.output_tokens).toLocaleString()} /{' '}
                      {Number(row.cached_tokens).toLocaleString()}
                    </td>
                    <td className="px-6 py-3 text-right tabular-nums">{row.p95_ttft_ms} ms</td>
                    <td className="px-6 py-3 text-right tabular-nums">{row.p95_tpot_ms} ms</td>
                    <td className="px-6 py-3 text-right tabular-nums font-medium text-emerald-400">
                      ${(Number(row.usd_cost_micros) / 1_000_000).toFixed(4)}
                    </td>
                  </tr>
                ))}
                {(!data || data.byModel.length === 0) && (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-zinc-500">
                      No model telemetry available.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
