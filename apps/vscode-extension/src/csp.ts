import { randomBytes } from 'node:crypto';

export function createNonce(): string {
  return randomBytes(16).toString('base64url');
}

/**
 * Generates a strict Webview Content Security Policy with per-render cryptographic nonce.
 * Disallows unsafe-inline scripts, eval, and arbitrary remote origins.
 */
export function buildWebviewCSP(cspSource: string, nonce: string): string {
  return [
    `default-src 'none'`,
    `img-src ${cspSource} https: data:`,
    `style-src ${cspSource} 'nonce-${nonce}'`,
    `script-src 'nonce-${nonce}'`,
    `font-src ${cspSource}`,
    `connect-src 'none'`,
    `frame-ancestors 'none'`,
  ].join('; ');
}
