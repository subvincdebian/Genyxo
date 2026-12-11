import { Injectable } from "@nestjs/common";
import { ByokCryptoService, EncryptedEnvelope } from "./byok-crypto.service";

export interface ZdrOrgPolicy {
  id: string;
  zdrEnabled: boolean;
  byokKmsKeyArn?: string | null;
}

const SENSITIVE_LOG_FIELDS = new Set([
  "prompt",
  "prompts",
  "response",
  "responses",
  "content",
  "message",
  "messages",
  "input",
  "output",
  "completion",
  "completions",
]);

@Injectable()
export class ZdrService {
  constructor(private readonly byokCrypto: ByokCryptoService) {}

  shouldPersistToDb(org?: ZdrOrgPolicy | null): boolean {
    return !org?.zdrEnabled;
  }

  shouldWriteToCache(org?: ZdrOrgPolicy | null): boolean {
    return !org?.zdrEnabled;
  }

  shouldWriteToRecall(org?: ZdrOrgPolicy | null): boolean {
    return !org?.zdrEnabled;
  }

  /**
   * Redacts prompt/response fields from log payloads when ZDR is enabled.
   */
  sanitizeForLogging<T extends Record<string, unknown>>(
    org: ZdrOrgPolicy | null | undefined,
    payload: T,
  ): Record<string, unknown> {
    if (!org?.zdrEnabled) return payload;
    const sanitized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(payload)) {
      if (SENSITIVE_LOG_FIELDS.has(key.toLowerCase())) {
        sanitized[key] = "[REDACTED_BY_ZDR]";
      } else if (value && typeof value === "object" && !Array.isArray(value)) {
        sanitized[key] = this.sanitizeForLogging(
          org,
          value as Record<string, unknown>,
        );
      } else {
        sanitized[key] = value;
      }
    }
    return sanitized;
  }

  /**
   * Prepares sensitive text (prompt/response) for storage according to org policy:
   * - ZDR enabled -> returns null (caller MUST NOT persist).
   * - BYOK KMS configured -> returns AES-256-GCM envelope encrypted payload.
   * - Standard -> returns plaintext.
   */
  async preparePayloadForStorage(
    org: ZdrOrgPolicy | null | undefined,
    plaintext: string,
  ): Promise<
    | { mode: "zdr_dropped"; stored: null }
    | { mode: "byok_encrypted"; stored: EncryptedEnvelope }
    | { mode: "plaintext"; stored: string }
  > {
    if (org?.zdrEnabled) {
      return { mode: "zdr_dropped", stored: null };
    }
    if (org?.byokKmsKeyArn) {
      const envelope = await this.byokCrypto.encrypt(
        org.id,
        org.byokKmsKeyArn,
        plaintext,
      );
      return { mode: "byok_encrypted", stored: envelope };
    }
    return { mode: "plaintext", stored: plaintext };
  }
}
