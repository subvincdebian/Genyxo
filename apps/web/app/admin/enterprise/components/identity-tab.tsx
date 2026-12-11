'use client';

import React, { useState } from 'react';
import {
  useGenerateScimTokenMutation,
  useSaveSsoMutation,
} from '../hooks/use-enterprise-portal';
import type { NotifyFn } from '../types';

interface IdentityTabProps {
  orgId: string;
  notify: NotifyFn;
}

export function IdentityTab({ orgId, notify }: IdentityTabProps) {
  const [ssoProvider, setSsoProvider] = useState<'SAML' | 'OIDC'>('SAML');
  const [ssoDomain, setSsoDomain] = useState('');
  const [idpEntityId, setIdpEntityId] = useState('');
  const [idpSsoUrl, setIdpSsoUrl] = useState('');
  const [idpCert, setIdpCert] = useState('');
  const [oidcIssuer, setOidcIssuer] = useState('');
  const [oidcClientId, setOidcClientId] = useState('');
  const [scimToken, setScimToken] = useState<string | null>(null);

  const saveSsoMutation = useSaveSsoMutation(orgId);
  const generateScimMutation = useGenerateScimTokenMutation(orgId);

  const handleSaveSso = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ssoDomain.trim()) {
      notify('err', 'Corporate email domain is required.');
      return;
    }
    try {
      await saveSsoMutation.mutateAsync({
        provider: ssoProvider,
        domain: ssoDomain.trim(),
        idpEntityId: ssoProvider === 'SAML' ? idpEntityId : undefined,
        idpSsoUrl: ssoProvider === 'SAML' ? idpSsoUrl : undefined,
        idpCertificate: ssoProvider === 'SAML' ? idpCert : undefined,
        oidcIssuer: ssoProvider === 'OIDC' ? oidcIssuer : undefined,
        oidcClientId: ssoProvider === 'OIDC' ? oidcClientId : undefined,
      });
      notify('ok', `${ssoProvider} SSO connection saved for ${ssoDomain.trim()}.`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to save SSO configuration.');
    }
  };

  const handleGenerateScimToken = async () => {
    try {
      const token = await generateScimMutation.mutateAsync();
      setScimToken(token);
      notify('ok', 'New SCIM 2.0 bearer token generated. Copy it now — it will not be shown again.');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to generate SCIM bearer token.');
    }
  };

  return (
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <form
        onSubmit={handleSaveSso}
        className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium">Single Sign-On (SAML 2.0 / OIDC)</h2>
          <div className="flex gap-1 bg-zinc-950 p-1 rounded-lg border border-zinc-800">
            {(['SAML', 'OIDC'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setSsoProvider(p)}
                className={`px-3 py-1 rounded text-xs font-medium ${
                  ssoProvider === p ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-400'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Corporate Email Domain</label>
            <input
              value={ssoDomain}
              onChange={(e) => setSsoDomain(e.target.value)}
              placeholder="acme.corp"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-sm"
            />
          </div>

          {ssoProvider === 'SAML' ? (
            <>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">IdP Entity ID</label>
                <input
                  value={idpEntityId}
                  onChange={(e) => setIdpEntityId(e.target.value)}
                  placeholder="https://idp.acme.corp/saml/metadata"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">IdP SSO URL</label>
                <input
                  value={idpSsoUrl}
                  onChange={(e) => setIdpSsoUrl(e.target.value)}
                  placeholder="https://idp.acme.corp/saml/sso"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">X.509 Certificate (PEM)</label>
                <textarea
                  rows={4}
                  value={idpCert}
                  onChange={(e) => setIdpCert(e.target.value)}
                  placeholder="-----BEGIN CERTIFICATE-----"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-xs font-mono"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">OIDC Issuer URL</label>
                <input
                  value={oidcIssuer}
                  onChange={(e) => setOidcIssuer(e.target.value)}
                  placeholder="https://acme.okta.com/oauth2/default"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">OIDC Client ID</label>
                <input
                  value={oidcClientId}
                  onChange={(e) => setOidcClientId(e.target.value)}
                  placeholder="0oa1bc2def3ghi4jkl5m"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-sm"
                />
              </div>
            </>
          )}
        </div>

        <button
          type="submit"
          disabled={saveSsoMutation.isPending}
          className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-medium py-2 text-sm transition-colors disabled:opacity-50"
        >
          {saveSsoMutation.isPending ? 'Saving…' : `Save ${ssoProvider} Configuration`}
        </button>
      </form>

      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6 space-y-5">
        <div>
          <h2 className="text-lg font-medium">SCIM 2.0 Directory Sync</h2>
          <p className="text-xs text-zinc-400 mt-1">
            Automate user &amp; group provisioning from Okta, Microsoft Entra ID, or JumpCloud.
          </p>
        </div>
        <div className="rounded-lg bg-zinc-950 border border-zinc-800 p-4 space-y-2 text-xs">
          <div className="flex justify-between gap-2">
            <span className="text-zinc-400">SCIM Base URL</span>
            <code className="text-emerald-300">https://api.genyxo.com/scim/v2</code>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-400">ACS Callback URL</span>
            <code className="text-zinc-200 break-all">
              https://api.genyxo.com/enterprise/sso/saml/{orgId}/acs
            </code>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleGenerateScimToken()}
          disabled={generateScimMutation.isPending}
          className="rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 font-medium px-4 py-2 text-sm disabled:opacity-50"
        >
          {generateScimMutation.isPending ? 'Generating…' : 'Generate SCIM 2.0 Bearer Token'}
        </button>

        {scimToken && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
            <div className="text-xs font-medium text-amber-300">
              Copy your SCIM token now — it is only displayed once:
            </div>
            <code className="block break-all text-xs bg-zinc-950 p-2 rounded text-amber-100">
              {scimToken}
            </code>
          </div>
        )}
      </div>
    </section>
  );
}
