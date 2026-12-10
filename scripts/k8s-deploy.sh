#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
K8S_DIR="${ROOT_DIR}/k8s"

if [ -n "${EXPECTED_KUBE_CONTEXT:-}" ]; then
    CURRENT_CONTEXT="$(kubectl config current-context 2>/dev/null || true)"
    if [ "$CURRENT_CONTEXT" != "$EXPECTED_KUBE_CONTEXT" ]; then
        echo "ERROR: Current kube-context '${CURRENT_CONTEXT}' does not match EXPECTED_KUBE_CONTEXT '${EXPECTED_KUBE_CONTEXT}'." >&2
        exit 1
    fi
fi

if [ ! -f "${K8S_DIR}/02-secret.yaml" ]; then
    echo "ERROR: Production secret manifest k8s/02-secret.yaml is required; no cluster changes were made." >&2
    exit 1
fi

if grep -Eiq '(replace-with-|change_me|your_|super_secure_)' "${K8S_DIR}/02-secret.yaml"; then
    echo "ERROR: Placeholder values detected in k8s/02-secret.yaml; refusing to deploy." >&2
    exit 1
fi

echo "==> [Kubernetes] Validating manifests..."
for manifest in 00-namespace.yaml 01-configmap.yaml database/migration-job.yaml \
    04-services.yaml 03-backend-deployment.yaml 03-frontend-deployment.yaml \
    05-hpa.yaml 06-pdb.yaml 07-ingress.yaml 08-networkpolicy.yaml; do
    kubectl apply --dry-run=server -f "${K8S_DIR}/${manifest}"
done
# Kubernetes validation errors can contain manifest values. Keep secrets out of logs.
if ! kubectl apply --server-side --dry-run=server -f "${K8S_DIR}/02-secret.yaml" >/dev/null 2>&1; then
    echo "ERROR: Production secret manifest validation failed; no cluster changes were made." >&2
    exit 1
fi

echo "==> [Kubernetes] Applying base infrastructure..."
kubectl apply -f "${K8S_DIR}/00-namespace.yaml"
kubectl apply -f "${K8S_DIR}/01-configmap.yaml"

echo "==> [Kubernetes] Applying production secrets (server-side apply to avoid last-applied-configuration leakage)..."
if ! kubectl apply --server-side --force-conflicts -f "${K8S_DIR}/02-secret.yaml" >/dev/null 2>&1; then
    echo "ERROR: Applying production secrets failed; workloads were not deployed." >&2
    exit 1
fi

kubectl apply -f "${K8S_DIR}/08-networkpolicy.yaml"

echo "==> [Kubernetes] Running database migrations with advisory lock..."
kubectl delete job/genyxo-db-migration -n genyxo --ignore-not-found --wait=true --timeout=120s
kubectl create -f "${K8S_DIR}/database/migration-job.yaml"
if ! kubectl wait --for=condition=complete --timeout=180s job/genyxo-db-migration -n genyxo; then
    echo "ERROR: Migration job failed or timed out. Logs:" >&2
    kubectl logs -n genyxo job/genyxo-db-migration --tail=100 >&2 || true
    exit 1
fi

echo "==> [Kubernetes] Deploying Services & Workloads..."
kubectl apply -f "${K8S_DIR}/04-services.yaml"
kubectl apply -f "${K8S_DIR}/03-backend-deployment.yaml"
kubectl apply -f "${K8S_DIR}/03-frontend-deployment.yaml"
kubectl apply -f "${K8S_DIR}/05-hpa.yaml"
kubectl apply -f "${K8S_DIR}/06-pdb.yaml"
kubectl apply -f "${K8S_DIR}/07-ingress.yaml"

echo "==> [Kubernetes] Waiting for deployment rollout..."
if ! kubectl rollout status deployment/genyxo-backend -n genyxo --timeout=180s; then
    echo "ERROR: Backend rollout failed; rolling back..." >&2
    kubectl rollout undo deployment/genyxo-backend -n genyxo || true
    exit 1
fi
if ! kubectl rollout status deployment/genyxo-frontend -n genyxo --timeout=180s; then
    echo "ERROR: Frontend rollout failed; rolling back..." >&2
    kubectl rollout undo deployment/genyxo-frontend -n genyxo || true
    exit 1
fi

echo "==> [Kubernetes] Current cluster status:"
kubectl get pods,svc,hpa,ingress -n genyxo
