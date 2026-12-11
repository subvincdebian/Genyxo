import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from "typeorm";

export enum SsoProviderType {
  SAML = "saml",
  OIDC = "oidc",
  WORKOS = "workos",
}

@Entity("sso_connections")
@Index(["orgId", "provider"])
export class SsoConnection {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Index()
  @Column({ name: "org_id", type: "uuid" })
  orgId!: string;

  @Column({ type: "varchar", length: 32 })
  provider!: SsoProviderType;

  @Column({ type: "boolean", default: true })
  enabled!: boolean;

  @Index()
  @Column({ type: "varchar", length: 255 })
  domain!: string;

  // SAML 2.0 fields
  @Column({ name: "idp_entity_id", type: "varchar", length: 512, nullable: true })
  idpEntityId?: string | null;

  @Column({ name: "idp_sso_url", type: "varchar", length: 1024, nullable: true })
  idpSsoUrl?: string | null;

  @Column({ name: "idp_certificate", type: "text", nullable: true })
  idpCertificate?: string | null;

  // OIDC fields
  @Column({ name: "oidc_issuer", type: "varchar", length: 512, nullable: true })
  oidcIssuer?: string | null;

  @Column({ name: "oidc_client_id", type: "varchar", length: 255, nullable: true })
  oidcClientId?: string | null;

  @Column({
    name: "oidc_client_secret_encrypted",
    type: "text",
    nullable: true,
  })
  oidcClientSecretEncrypted?: string | null;

  @Column({ name: "oidc_authorization_url", type: "varchar", length: 1024, nullable: true })
  oidcAuthorizationUrl?: string | null;

  @Column({ name: "oidc_token_url", type: "varchar", length: 1024, nullable: true })
  oidcTokenUrl?: string | null;

  // Optional WorkOS Connection ID
  @Column({ name: "workos_connection_id", type: "varchar", length: 255, nullable: true })
  workosConnectionId?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
