# Genyxo SOC2 Type II Technical Controls & DRP Matrix

Working evidence map for [deployment review](../DEPLOYMENT.md). Treat entries as controls to verify. This document does not establish certification, an audit opinion, a vendor agreement or a measured SLA. For each control record the environment, revision, owner, dated evidence and open exceptions. PostgreSQL RLS requires separate validation from local MySQL tests.

Run recovery drills only in an authorized isolated environment. Replace example identifiers, verify the account and region, protect restored data and plan cleanup. Record the last recovered transaction and time to verified application readiness.

## 1. Trust Services Criteria (TSC) Control Matrix

| Control ID     | TSC Category               | Control Domain                                                                                             | Implementation Artifact                                                                                                                                                                                                                                     | Automated Verification / Test                                                                                           |
| :------------- | :------------------------- | :--------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| **CC6.1-KMS**  | Security                   | Encryption at Rest & Key Rotation (KMS CMK, EKS Secrets, RDS, Redis, S3)                                   | `infra/terraform/modules/kms/main.tf`, `infra/terraform/modules/kubernetes/main.tf`, `infra/terraform/modules/postgresql/main.tf`, `infra/terraform/modules/redis/main.tf`, `infra/terraform/modules/storage/main.tf`                                       | `.github/workflows/terraform-iac.yml` (`terraform validate`, `tflint`, `checkov` 0 HIGH/CRITICAL)                       |
| **CC6.1-ESO**  | Security                   | Secrets Management (Zero static secrets in Git; IRSA + External Secrets Operator)                          | `infra/terraform/modules/external-secrets/main.tf`, `helm/genyxo/templates/secret.yaml`                                                                                                                                                                     | `.github/workflows/ci-cd.yml` (Gitleaks secret scan), `scripts/check-repository.mjs`                                    |
| **CC6.2-RBAC** | Security                   | Least-Privilege Access Control & GitOps Separation of Duties                                               | `gitops/argocd/appproject.yaml` (`platform-developer` vs `platform-sre`, prod delete denied), `infra/terraform/modules/external-secrets/main.tf`                                                                                                            | `scripts/check-repository.mjs`, ArgoCD RBAC policy enforcement                                                          |
| **CC6.3-RLS**  | Security / Confidentiality | Multi-Tenant Row-Level Security (RLS) & Tenant Isolation                                                   | PostgreSQL tenant-scoped queries & migrations in `apps/backend/`                                                                                                                                                                                            | `pnpm run backend:test`, `pnpm run test:e2e`                                                                            |
| **CC6.6-NET**  | Security                   | Network Segmentation, Private Control Plane, TLS 1.3 & Edge WAF                                            | `helm/genyxo/templates/networkpolicy.yaml`, `infra/terraform/modules/cloudflare-waf/main.tf`, `infra/terraform/modules/kubernetes/main.tf` (`endpoint_public_access = false`)                                                                               | `.github/workflows/terraform-iac.yml` (Checkov), `helm template`                                                        |
| **CC6.8-POL**  | Security                   | Kubernetes Admission Control (Kyverno: non-root, no privilege escalation, no `:latest`, probes, limits)    | `k8s/kyverno/disallow-root-user.yaml`, `k8s/kyverno/disallow-privilege-escalation.yaml`, `k8s/kyverno/disallow-host-namespaces.yaml`, `k8s/kyverno/disallow-latest-tag.yaml`, `k8s/kyverno/require-probes.yaml`, `k8s/kyverno/require-resource-limits.yaml` | `scripts/check-repository.mjs` YAML validation, Kyverno cluster admission webhook                                       |
| **CC7.1-SC**   | Security                   | Supply-Chain Integrity (SLSA Build Provenance, Cosign Keyless Signing, CycloneDX SBOM, Trivy Gate)         | `.github/workflows/ci-cd.yml` (`security-scan` job)                                                                                                                                                                                                         | Trivy `CRITICAL,HIGH` `exit-code: 1`, Syft SBOM, Cosign OIDC signature + attestation, `actions/attest-build-provenance` |
| **CC7.2-AUD**  | Security / Monitoring      | Immutable Audit Logging (EKS Control Plane Audit, PostgreSQL `pgaudit`, S3 Access Logs, Prometheus Alerts) | `infra/terraform/modules/kubernetes/main.tf` (365-day KMS-encrypted CloudWatch logs), `infra/terraform/modules/postgresql/main.tf` (`pgaudit.log = ddl,role`), `k8s/monitoring/prometheus-rules.yaml`                                                       | CloudWatch log retention & Checkov audit logging checks                                                                 |
| **CC8.1-CD**   | Change Management          | Progressive Delivery & Automated SLO Rollback (5% → 25% → 100%)                                            | `helm/genyxo/templates/backend-rollout.yaml`, `helm/genyxo/templates/analysis-template.yaml`, `gitops/argocd/application-production.yaml`                                                                                                                   | Argo Rollouts `AnalysisTemplate` aborts & rolls back automatically when 5xx > 1% or 14.4x SLO burn-rate                 |
| **A1.2-CHAOS** | Availability               | Continuous Load & Chaos Resilience Testing                                                                 | `tests/load/api-sse-load.js`, `tests/chaos/pg-replica-failure.yaml`, `tests/chaos/redis-loss.yaml`, `tests/chaos/llm-provider-timeout.yaml`, `.github/workflows/chaos-load-test.yml`                                                                        | Weekly scheduled k6 (`http_5xx_rate < 1%`, `p95 < 500ms`) + Chaos Mesh fault injection                                  |
| **C1.2-ZDR**   | Confidentiality            | Zero Data Retention (ZDR) for External LLM Providers                                                       | Enterprise ZDR agreements + no-logging headers on LLM proxy calls in `apps/backend/`                                                                                                                                                                        | Backend unit/contract tests & vendor DPA audit                                                                          |

---

## 2. Disaster Recovery Plan (DRP), RPO & RTO

### Proposed targets for validation

- **RPO (Recovery Point Objective):** `< 5 minutes` (continuous WAL archiving via RDS Automated Backups with 35-day PITR retention + Multi-AZ synchronous standby).
- **RTO (Recovery Time Objective):** `< 15 minutes`.

### Automated Backup & Restore Verification Procedure

1. **Continuous Backups:** `infra/terraform/modules/postgresql/main.tf` enforces `multi_az = true`, `backup_retention_period = 35`, `deletion_protection = true`, and KMS-encrypted snapshots. The [backup script](../scripts/db-backup.sh) uses mysqldump. Its [tests](../scripts/tests/db-backup.test.mjs) do not establish PostgreSQL recovery. Verify the actual RDS configuration and restore a separate instance for the drill.
2. **Quarterly DR Restore Drill (RTO < 15 min / RPO < 5 min):**
   ```bash
   # 1. Record drill start timestamp
   START_TS=$(date -u +%s)

   # 2. Restore PostgreSQL to point-in-time (latest restorable time, RPO < 5m)
   aws rds restore-db-instance-to-point-in-time \
     --source-db-instance-identifier genyxo-prod-eu-central-1-postgres-primary \
     --target-db-instance-identifier genyxo-dr-drill-$(date +%Y%m%d) \
     --use-latest-restorable-time \
     --db-subnet-group-name genyxo-prod-eu-central-1-pg-subnets \
     --no-publicly-accessible

   # 3. Wait until available and verify row counts + schema integrity
   aws rds wait db-instance-available \
     --db-instance-identifier genyxo-dr-drill-$(date +%Y%m%d)

   # 4. Measure elapsed RTO (must be < 900 seconds)
   END_TS=$(date -u +%s)
   echo "DR Restore RTO: $((END_TS - START_TS)) seconds"
   ```
3. **Canary Auto-Rollback Verification (5xx > 1%):**
   - Deploy canary revision with `Argo Rollouts` (`helm/genyxo/templates/backend-rollout.yaml`).
   - Inject synthetic 5xx responses (> 1% of canary traffic) against `genyxo-backend-canary-svc`.
   - Confirm `AnalysisRun` (`genyxo-slo-burn-rate`) transitions to `Failed` within 60s and Argo Rollouts automatically sets canary weight to `0%` and marks rollout `Degraded`/`Aborted`.
