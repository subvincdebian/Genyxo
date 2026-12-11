#!/usr/bin/env bash
set -euo pipefail

BACKEND_URL="${BACKEND_URL:-https://staging.genyxo.com}"
AI_GATEWAY_URL="${AI_GATEWAY_URL:-https://ai-staging.genyxo.com}"
LOAD_PROFILE="${LOAD_PROFILE:-baseline}"
BACKEND_JWT="${BACKEND_JWT:-}"
GATEWAY_API_KEY="${GATEWAY_API_KEY:-}"
METRICS_SCRAPE_TOKEN="${METRICS_SCRAPE_TOKEN:-}"
GATEWAY_MODEL="${GATEWAY_MODEL:-gpt-4o-mini}"
K8S_NAMESPACE="${K8S_NAMESPACE:-}"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TIMESTAMP="$(date -u +%Y%m%d-%H%M%S)"
RESULTS_DIR="${REPO_ROOT}/tests/load/results/${TIMESTAMP}"
mkdir -p "${RESULTS_DIR}"

capture_metrics() {
  local phase="$1"
  local auth_args=()
  if [[ -n "${METRICS_SCRAPE_TOKEN}" ]]; then
    auth_args=(-H "Authorization: Bearer ${METRICS_SCRAPE_TOKEN}")
  fi

  if ! curl -fsS --max-time 10 "${auth_args[@]}" "${BACKEND_URL%/}/metrics" > "${RESULTS_DIR}/backend-metrics-${phase}.txt" 2>/dev/null; then
    echo "# Failed to scrape backend /metrics" > "${RESULTS_DIR}/backend-metrics-${phase}.txt"
  fi

  if ! curl -fsS --max-time 10 "${AI_GATEWAY_URL%/}/metrics" > "${RESULTS_DIR}/gateway-metrics-${phase}.txt" 2>/dev/null; then
    echo "# Failed to scrape ai-gateway /metrics" > "${RESULTS_DIR}/gateway-metrics-${phase}.txt"
  fi

  if [[ -n "${K8S_NAMESPACE}" ]] && command -v kubectl >/dev/null 2>&1; then
    kubectl top pods -n "${K8S_NAMESPACE}" > "${RESULTS_DIR}/k8s-top-${phase}.txt" 2>&1 || true
  fi
}

extract_metric() {
  local file="$1"
  local name="$2"
  awk -v m="$name" '$1 ~ "^"m"(\\{.*\\})?$" { print $2; found=1; exit } END { if (!found) print "n/a" }' "$file" 2>/dev/null || echo "n/a"
}

echo "[1/3] Capturing BEFORE metrics snapshots..."
capture_metrics "before"

echo "[2/3] Running k6 staging suite (profile=${LOAD_PROFILE})..."
K6_EXIT=0
if command -v k6 >/dev/null 2>&1; then
  BACKEND_URL="${BACKEND_URL}" \
  AI_GATEWAY_URL="${AI_GATEWAY_URL}" \
  LOAD_PROFILE="${LOAD_PROFILE}" \
  BACKEND_JWT="${BACKEND_JWT}" \
  GATEWAY_API_KEY="${GATEWAY_API_KEY}" \
  GATEWAY_MODEL="${GATEWAY_MODEL}" \
  SUMMARY_PATH="${RESULTS_DIR}/k6-summary.json" \
  k6 run "${REPO_ROOT}/tests/load/staging-suite.js" || K6_EXIT=$?
elif command -v docker >/dev/null 2>&1; then
  docker run --rm \
    -v "${REPO_ROOT}:/work" \
    -w /work \
    -e "BACKEND_URL=${BACKEND_URL}" \
    -e "AI_GATEWAY_URL=${AI_GATEWAY_URL}" \
    -e "LOAD_PROFILE=${LOAD_PROFILE}" \
    -e "BACKEND_JWT=${BACKEND_JWT}" \
    -e "GATEWAY_API_KEY=${GATEWAY_API_KEY}" \
    -e "GATEWAY_MODEL=${GATEWAY_MODEL}" \
    -e "SUMMARY_PATH=/work/tests/load/results/${TIMESTAMP}/k6-summary.json" \
    grafana/k6:latest run /work/tests/load/staging-suite.js || K6_EXIT=$?
else
  echo "Neither k6 nor docker is installed." >&2
  exit 1
fi

echo "[3/3] Capturing AFTER metrics snapshots..."
capture_metrics "after"

BE_BEFORE="${RESULTS_DIR}/backend-metrics-before.txt"
BE_AFTER="${RESULTS_DIR}/backend-metrics-after.txt"
GW_BEFORE="${RESULTS_DIR}/gateway-metrics-before.txt"
GW_AFTER="${RESULTS_DIR}/gateway-metrics-after.txt"

cat > "${RESULTS_DIR}/profile-report.md" <<EOF
# Staging Load & Resource Profile (${TIMESTAMP})

- **Profile**: \`${LOAD_PROFILE}\`
- **Backend URL**: \`${BACKEND_URL}\`
- **AI Gateway URL**: \`${AI_GATEWAY_URL}\`
- **k6 Exit Code**: \`${K6_EXIT}\`

## apps/backend (Node.js) Resource Delta
| Metric | Before | After |
|---|---|---|
| \`genyxo_process_resident_memory_bytes\` | $(extract_metric "${BE_BEFORE}" "genyxo_process_resident_memory_bytes") | $(extract_metric "${BE_AFTER}" "genyxo_process_resident_memory_bytes") |
| \`genyxo_nodejs_heap_size_used_bytes\` | $(extract_metric "${BE_BEFORE}" "genyxo_nodejs_heap_size_used_bytes") | $(extract_metric "${BE_AFTER}" "genyxo_nodejs_heap_size_used_bytes") |
| \`genyxo_nodejs_eventloop_lag_p99_seconds\` | $(extract_metric "${BE_BEFORE}" "genyxo_nodejs_eventloop_lag_p99_seconds") | $(extract_metric "${BE_AFTER}" "genyxo_nodejs_eventloop_lag_p99_seconds") |
| \`genyxo_process_cpu_seconds_total\` | $(extract_metric "${BE_BEFORE}" "genyxo_process_cpu_seconds_total") | $(extract_metric "${BE_AFTER}" "genyxo_process_cpu_seconds_total") |

## apps/ai-gateway (Go) Resource Delta
| Metric | Before | After |
|---|---|---|
| \`ai_gateway_heap_alloc_bytes\` | $(extract_metric "${GW_BEFORE}" "ai_gateway_heap_alloc_bytes") | $(extract_metric "${GW_AFTER}" "ai_gateway_heap_alloc_bytes") |
| \`ai_gateway_goroutines\` | $(extract_metric "${GW_BEFORE}" "ai_gateway_goroutines") | $(extract_metric "${GW_AFTER}" "ai_gateway_goroutines") |
| \`ai_gateway_active_streams\` | $(extract_metric "${GW_BEFORE}" "ai_gateway_active_streams") | $(extract_metric "${GW_AFTER}" "ai_gateway_active_streams") |
| \`ai_gateway_cache_entries\` | $(extract_metric "${GW_BEFORE}" "ai_gateway_cache_entries") | $(extract_metric "${GW_AFTER}" "ai_gateway_cache_entries") |
| \`ai_gateway_cache_misses_total\` | $(extract_metric "${GW_BEFORE}" "ai_gateway_cache_misses_total") | $(extract_metric "${GW_AFTER}" "ai_gateway_cache_misses_total") |
EOF

echo "Profile report written to: ${RESULTS_DIR}/profile-report.md"
exit "${K6_EXIT}"
