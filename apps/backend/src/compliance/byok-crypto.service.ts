import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "crypto";
import { Injectable } from "@nestjs/common";

export interface KmsProvider {
  wrapKey(kmsKeyArn: string, plaintextDek: Buffer): Promise<string>;
  unwrapKey(kmsKeyArn: string, wrappedDek: string): Promise<Buffer>;
}

export interface EncryptedEnvelope {
  v: 1;
  alg: "AES-256-GCM";
  kmsKeyArn: string;
  wrappedDek: string;
  iv: string;
  authTag: string;
  ciphertext: string;
}

/**
 * Default local KMS adapter for dev/CI; in production, swap with AWS KMS
 * (`@aws-sdk/client-kms` Encrypt/Decrypt) or GCP KMS (`@google-cloud/kms`).
 */
class LocalEnvelopeKmsProvider implements KmsProvider {
  private deriveKek(kmsKeyArn: string): Buffer {
    const masterSecret = process.env.BYOK_LOCAL_MASTER_SECRET || "";
    if (masterSecret.length < 32)
      throw new Error("BYOK_LOCAL_MASTER_SECRET is not configured");
    return createHash("sha256")
      .update(`${masterSecret}:${kmsKeyArn}`, "utf8")
      .digest();
  }

  async wrapKey(kmsKeyArn: string, plaintextDek: Buffer): Promise<string> {
    const kek = this.deriveKek(kmsKeyArn);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", kek, iv);
    const enc = Buffer.concat([cipher.update(plaintextDek), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, enc]).toString("base64");
  }

  async unwrapKey(kmsKeyArn: string, wrappedDek: string): Promise<Buffer> {
    const kek = this.deriveKek(kmsKeyArn);
    const raw = Buffer.from(wrappedDek, "base64");
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const enc = raw.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", kek, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]);
  }
}

@Injectable()
export class ByokCryptoService {
  private readonly defaultProvider: KmsProvider =
    new LocalEnvelopeKmsProvider();
  private awsKmsProvider?: KmsProvider;
  private gcpKmsProvider?: KmsProvider;

  setKmsProvider(provider: KmsProvider): void {
    this.awsKmsProvider = provider;
    this.gcpKmsProvider = provider;
  }

  registerAwsKmsProvider(provider: KmsProvider): void {
    this.awsKmsProvider = provider;
  }

  registerGcpKmsProvider(provider: KmsProvider): void {
    this.gcpKmsProvider = provider;
  }

  resolveKmsProvider(kmsKeyArn: string): KmsProvider {
    if (kmsKeyArn.startsWith("arn:aws:kms:") && this.awsKmsProvider) {
      return this.awsKmsProvider;
    }
    if (kmsKeyArn.startsWith("projects/") && this.gcpKmsProvider) {
      return this.gcpKmsProvider;
    }
    return this.defaultProvider;
  }

  async encrypt(
    orgId: string,
    kmsKeyArn: string,
    plaintext: string,
  ): Promise<EncryptedEnvelope> {
    const dek = randomBytes(32);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", dek, iv);
    cipher.setAAD(Buffer.from(orgId, "utf8"));
    const ciphertext = Buffer.concat([
      cipher.update(plaintext, "utf8"),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();
    const provider = this.resolveKmsProvider(kmsKeyArn);
    const wrappedDek = await provider.wrapKey(kmsKeyArn, dek);

    return {
      v: 1,
      alg: "AES-256-GCM",
      kmsKeyArn,
      wrappedDek,
      iv: iv.toString("base64"),
      authTag: authTag.toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    };
  }

  async decrypt(orgId: string, envelope: EncryptedEnvelope): Promise<string> {
    const provider = this.resolveKmsProvider(envelope.kmsKeyArn);
    const dek = await provider.unwrapKey(
      envelope.kmsKeyArn,
      envelope.wrappedDek,
    );
    const decipher = createDecipheriv(
      "aes-256-gcm",
      dek,
      Buffer.from(envelope.iv, "base64"),
    );
    decipher.setAAD(Buffer.from(orgId, "utf8"));
    decipher.setAuthTag(Buffer.from(envelope.authTag, "base64"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, "base64")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  }
}
