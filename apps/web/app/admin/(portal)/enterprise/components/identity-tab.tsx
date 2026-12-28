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
    <section className="gx:grid gx:grid-cols-1 gx:lg:grid-cols-2 gx:gap-6">
      <form
        onSubmit={handleSaveSso}
        className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-6 gx:space-y-4"
      >
        <div className="gx:flex gx:items-center gx:justify-between">
          <h2 className="gx:text-lg gx:font-medium">Single Sign-On (SAML 2.0 / OIDC)</h2>
          <div className="gx:flex gx:gap-1 gx:bg-[var(--gx-bg)] gx:p-1 gx:rounded-lg gx:border gx:border-[var(--gx-border)]">
            {(['SAML', 'OIDC'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setSsoProvider(p)}
                className={`gx:px-3 gx:py-1 gx:rounded gx:text-xs gx:font-medium ${
                  ssoProvider === p ? 'gx:bg-[var(--good)] gx:text-[var(--gx-bg)]' : 'gx:text-[var(--gx-muted)]'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="gx:space-y-3">
          <div>
            <label className="gx:block gx:text-xs gx:text-[var(--gx-muted)] gx:mb-1">Corporate Email Domain</label>
            <input
              value={ssoDomain}
              onChange={(e) => setSsoDomain(e.target.value)}
              placeholder="acme.corp"
              className="gx:w-full gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-sm"
            />
          </div>

          {ssoProvider === 'SAML' ? (
            <>
              <div>
                <label className="gx:block gx:text-xs gx:text-[var(--gx-muted)] gx:mb-1">IdP Entity ID</label>
                <input
                  value={idpEntityId}
                  onChange={(e) => setIdpEntityId(e.target.value)}
                  placeholder="https://idp.acme.corp/saml/metadata"
                  className="gx:w-full gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-sm"
                />
              </div>
              <div>
                <label className="gx:block gx:text-xs gx:text-[var(--gx-muted)] gx:mb-1">IdP SSO URL</label>
                <input
                  value={idpSsoUrl}
                  onChange={(e) => setIdpSsoUrl(e.target.value)}
                  placeholder="https://idp.acme.corp/saml/sso"
                  className="gx:w-full gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-sm"
                />
              </div>
              <div>
                <label className="gx:block gx:text-xs gx:text-[var(--gx-muted)] gx:mb-1">X.509 Certificate (PEM)</label>
                <textarea
                  rows={4}
                  value={idpCert}
                  onChange={(e) => setIdpCert(e.target.value)}
                  placeholder="-----BEGIN CERTIFICATE-----"
                  className="gx:w-full gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-xs gx:font-mono"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="gx:block gx:text-xs gx:text-[var(--gx-muted)] gx:mb-1">OIDC Issuer URL</label>
                <input
                  value={oidcIssuer}
                  onChange={(e) => setOidcIssuer(e.target.value)}
                  placeholder="https://acme.okta.com/oauth2/default"
                  className="gx:w-full gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-sm"
                />
              </div>
              <div>
                <label className="gx:block gx:text-xs gx:text-[var(--gx-muted)] gx:mb-1">OIDC Client ID</label>
                <input
                  value={oidcClientId}
                  onChange={(e) => setOidcClientId(e.target.value)}
                  placeholder="0oa1bc2def3ghi4jkl5m"
                  className="gx:w-full gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:rounded-md gx:px-3 gx:py-2 gx:text-sm"
                />
              </div>
            </>
          )}
        </div>

        <button
          type="submit"
          disabled={saveSsoMutation.isPending}
          className="gx:w-full gx:rounded-lg gx:bg-[var(--good)] gx:hover:bg-[var(--good)] gx:text-[var(--gx-bg)] gx:font-medium gx:py-2 gx:text-sm gx:transition-colors gx:disabled:opacity-50"
        >
          {saveSsoMutation.isPending ? 'Saving…' : `Save ${ssoProvider} Configuration`}
        </button>
      </form>

      <div className="gx:rounded-xl gx:border gx:border-[var(--gx-border)] gx:bg-[var(--gx-surface)] gx:p-6 gx:space-y-5">
        <div>
          <h2 className="gx:text-lg gx:font-medium">SCIM 2.0 Directory Sync</h2>
          <p className="gx:text-xs gx:text-[var(--gx-muted)] gx:mt-1">
            Automate user &amp; group provisioning from Okta, Microsoft Entra ID, or JumpCloud.
          </p>
        </div>
        <div className="gx:rounded-lg gx:bg-[var(--gx-bg)] gx:border gx:border-[var(--gx-border)] gx:p-4 gx:space-y-2 gx:text-xs">
          <div className="gx:flex gx:justify-between gx:gap-2">
            <span className="gx:text-[var(--gx-muted)]">SCIM Base URL</span>
            <code className="gx:text-[var(--good)]">https://api.genyxo.com/scim/v2</code>
          </div>
          <div className="gx:flex gx:justify-between gx:gap-2">
            <span className="gx:text-[var(--gx-muted)]">ACS Callback URL</span>
            <code className="gx:text-[var(--gx-text)] gx:break-all">
              https://api.genyxo.com/enterprise/sso/saml/{orgId}/acs
            </code>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleGenerateScimToken()}
          disabled={generateScimMutation.isPending}
          className="gx:rounded-lg gx:bg-[var(--gx-text)] gx:hover:bg-white gx:text-[var(--gx-bg)] gx:font-medium gx:px-4 gx:py-2 gx:text-sm gx:disabled:opacity-50"
        >
          {generateScimMutation.isPending ? 'Generating…' : 'Generate SCIM 2.0 Bearer Token'}
        </button>

        {scimToken && (
          <div className="gx:rounded-lg gx:border gx:border-[var(--warn)] gx:bg-[var(--gx-hover)] gx:p-4 gx:space-y-2">
            <div className="gx:text-xs gx:font-medium gx:text-[var(--warn)]">
              Copy your SCIM token now — it is only displayed once:
            </div>
            <code className="gx:block gx:break-all gx:text-xs gx:bg-[var(--gx-bg)] gx:p-2 gx:rounded gx:text-[var(--warn)]">
              {scimToken}
            </code>
          </div>
        )}
      </div>
    </section>
  );
}
