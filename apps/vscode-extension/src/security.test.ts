import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildWebviewCSP, createNonce } from './csp.js';
import { scrubSecrets } from './scrub.js';

describe('genyxo-vscode security', () => {
  it('redacts API keys, JWTs, and .env secrets before sending context', () => {
    const sample = [
      'API_KEY=supersecretvalue123',
      'const k = "gx_live_1234567890abcdef1234";',
      'const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";',
    ].join('\n');

    const res = scrubSecrets(sample);
    assert.equal(res.redactions, 3);
    assert.doesNotMatch(res.text, /supersecretvalue123/);
    assert.doesNotMatch(res.text, /gx_live_/);
    assert.doesNotMatch(res.text, /eyJhbGciOiJIUzI1NiJ9/);
  });

  it('builds strict Webview CSP with cryptographic nonce and no unsafe-inline/eval', () => {
    const nonce = createNonce();
    assert.ok(nonce.length >= 20);
    const csp = buildWebviewCSP('vscode-webview://test', nonce);
    assert.match(csp, new RegExp(`script-src 'nonce-${nonce}'`));
    assert.doesNotMatch(csp, /unsafe-inline/);
    assert.doesNotMatch(csp, /unsafe-eval/);
  });
});
