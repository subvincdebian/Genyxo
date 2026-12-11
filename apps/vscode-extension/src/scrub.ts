const SECRET_PATTERNS: ReadonlyArray<{ name: string; regex: RegExp }> = [
  { name: 'PRIVATE_KEY', regex: /-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g },
  { name: 'GENYXO_KEY', regex: /\bgx_[A-Za-z0-9_-]{16,}\b/g },
  { name: 'OPENAI_KEY', regex: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { name: 'AWS_ACCESS_KEY', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'JWT', regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { name: 'ENV_SECRET', regex: /^([A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|API_KEY|PRIVATE_KEY)[A-Z0-9_]*\s*=\s*)(.+)$/gm },
];

export interface ScrubResult {
  text: string;
  redactions: number;
}

/**
 * Redacts credentials, tokens, private keys, and .env secrets before sending
 * editor selections or file context to /v1/messages.
 */
export function scrubSecrets(input: string): ScrubResult {
  let redactions = 0;
  let text = input;

  for (const { name, regex } of SECRET_PATTERNS) {
    regex.lastIndex = 0;
    if (name === 'ENV_SECRET') {
      text = text.replace(regex, (_match, prefix: string) => {
        redactions++;
        return `${prefix}[REDACTED:${name}]`;
      });
    } else {
      text = text.replace(regex, () => {
        redactions++;
        return `[REDACTED:${name}]`;
      });
    }
  }

  return { text, redactions };
}
