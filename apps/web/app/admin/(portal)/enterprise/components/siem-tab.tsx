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
    <section className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-6 gx:space-y-5 gx:max-w-3xl">
      <div className="gx:flex gx:items-center gx:justify-between">
        <div>
          <h2 className="gx:text-lg gx:font-medium">SIEM destination</h2>
          <p className="gx:text-xs gx:text-[var(--gx-muted)]">
            You can prepare the destination now. Genyxo does not send events to it yet.
          </p>
        </div>
        <label className="gx:flex gx:items-center gx:gap-2 gx:text-sm">
          <input
            type="checkbox"
            checked={siem.enabled}
            onChange={(e) => updateSiem((s) => ({ ...s, enabled: e.target.checked }))}
          />
          <span>Enabled</span>
        </label>
      </div>

      <div className="gx:grid gx:grid-cols-1 gx:md:grid-cols-2 gx:gap-4">
        <div>
          <label className="gx:block gx:text-xs gx:text-[var(--gx-muted)] gx:mb-1">Destination Provider</label>
          <select
            value={siem.provider}
            onChange={(e) =>
              updateSiem((s) => ({ ...s, provider: e.target.value as SiemConfig['provider'] }))
            }
            className="gx:w-full gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-sm"
          >
            <option value="splunk_hec">Splunk HEC</option>
            <option value="datadog">Datadog Logs</option>
            <option value="aws_s3">AWS S3 / Security Lake</option>
            <option value="webhook">Custom HTTPS Webhook</option>
          </select>
        </div>
        <div>
          <label className="gx:block gx:text-xs gx:text-[var(--gx-muted)] gx:mb-1">Payload Schema</label>
          <select
            value={siem.format}
            onChange={(e) =>
              updateSiem((s) => ({ ...s, format: e.target.value as SiemConfig['format'] }))
            }
            className="gx:w-full gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-sm"
          >
            <option value="JSONL">JSONL (NDJSON)</option>
            <option value="OCSF">OCSF v1.1</option>
            <option value="CEF">ArcSight CEF</option>
          </select>
        </div>
      </div>

      <div>
        <label className="gx:block gx:text-xs gx:text-[var(--gx-muted)] gx:mb-1">Ingest Endpoint URL</label>
        <input
          value={siem.endpointUrl}
          onChange={(e) => updateSiem((s) => ({ ...s, endpointUrl: e.target.value }))}
          placeholder="https://hec.splunk.acme.corp:8088/services/collector/event"
          className="gx:w-full gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-sm gx:font-mono"
        />
      </div>

      <div className="gx:flex gx:flex-wrap gx:gap-3 gx:pt-2">
        <button
          type="button"
          disabled={saveSettingsMutation.isPending}
          onClick={() => void handleSaveSiem()}
          className="gx:rounded-lg gx:bg-[var(--good)] gx:hover:bg-[var(--good)] gx:text-[var(--gx-bg)] gx:font-medium gx:px-4 gx:py-2 gx:text-sm gx:disabled:opacity-50"
        >
          {saveSettingsMutation.isPending ? 'Saving…' : 'Save settings'}
        </button>
      </div>
    </section>
  );
}
