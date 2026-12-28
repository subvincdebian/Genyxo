'use client';

import React, { useState } from 'react';
import {
  useEnterpriseSettingsQuery,
  useSaveEnterpriseSettingsMutation,
} from '../hooks/use-enterprise-portal';
import {
  DEFAULT_ENTERPRISE_SETTINGS,
  type NotifyFn,
  type SiemConfig,
} from '../types';
import { QueryErrorState, QueryLoadingState } from './query-state-card';

interface SiemTabProps {
  orgId: string;
  notify: NotifyFn;
}

export function SiemTab({ orgId, notify }: SiemTabProps) {
  const settingsQuery = useEnterpriseSettingsQuery(orgId);
  const saveSettingsMutation = useSaveEnterpriseSettingsMutation(orgId);

  const [draftSiem, setDraftSiem] = useState<SiemConfig | null>(null);

  const currentSettings = settingsQuery.data ?? DEFAULT_ENTERPRISE_SETTINGS;
  const siem = draftSiem ?? currentSettings.siem;

  const updateSiem = (updater: (prev: SiemConfig) => SiemConfig) => {
    setDraftSiem((prev) => updater(prev ?? currentSettings.siem));
  };

  const handleSaveSiem = async () => {
    try {
      await saveSettingsMutation.mutateAsync({
        ...currentSettings,
        siem,
      });
      setDraftSiem(null);
      notify('ok', 'SIEM settings saved. Delivery is not available yet.');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to save SIEM settings.');
    }
  };

  if (settingsQuery.isLoading) {
    return <QueryLoadingState label="Loading SIEM configuration…" />;
  }

  if (settingsQuery.isError) {
    return (
      <QueryErrorState
        title="Failed to load SIEM configuration"
        error={settingsQuery.error}
        onRetry={() => void settingsQuery.refetch()}
        isRetrying={settingsQuery.isFetching}
      />
    );
  }

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6 space-y-5 max-w-3xl">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-medium">SIEM destination</h2>
          <p className="text-xs text-zinc-400">
            You can prepare the destination now. Genyxo does not send events to it yet.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={siem.enabled}
            onChange={(e) => updateSiem((s) => ({ ...s, enabled: e.target.checked }))}
          />
          <span>Enabled</span>
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-zinc-400 mb-1">Destination Provider</label>
          <select
            value={siem.provider}
            onChange={(e) =>
              updateSiem((s) => ({ ...s, provider: e.target.value as SiemConfig['provider'] }))
            }
            className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-sm"
          >
            <option value="splunk_hec">Splunk HEC</option>
            <option value="datadog">Datadog Logs</option>
            <option value="aws_s3">AWS S3 / Security Lake</option>
            <option value="webhook">Custom HTTPS Webhook</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-zinc-400 mb-1">Payload Schema</label>
          <select
            value={siem.format}
            onChange={(e) =>
              updateSiem((s) => ({ ...s, format: e.target.value as SiemConfig['format'] }))
            }
            className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-sm"
          >
            <option value="JSONL">JSONL (NDJSON)</option>
            <option value="OCSF">OCSF v1.1</option>
            <option value="CEF">ArcSight CEF</option>
          </select>
        </div>
      </div>

      <div>
        <label className="block text-xs text-zinc-400 mb-1">Ingest Endpoint URL</label>
        <input
          value={siem.endpointUrl}
          onChange={(e) => updateSiem((s) => ({ ...s, endpointUrl: e.target.value }))}
          placeholder="https://hec.splunk.acme.corp:8088/services/collector/event"
          className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-sm font-mono"
        />
      </div>

      <div className="flex flex-wrap gap-3 pt-2">
        <button
          type="button"
          disabled={saveSettingsMutation.isPending}
          onClick={() => void handleSaveSiem()}
          className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-medium px-4 py-2 text-sm disabled:opacity-50"
        >
          {saveSettingsMutation.isPending ? 'Saving…' : 'Save settings'}
        </button>
      </div>
    </section>
  );
}
