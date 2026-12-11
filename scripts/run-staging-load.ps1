param(
  [string]$BackendUrl = $(if ($env:BACKEND_URL) { $env:BACKEND_URL } else { "https://staging.genyxo.com" }),
  [string]$AiGatewayUrl = $(if ($env:AI_GATEWAY_URL) { $env:AI_GATEWAY_URL } else { "https://ai-staging.genyxo.com" }),
  [ValidateSet("smoke", "baseline", "stress")]
  [string]$LoadProfile = $(if ($env:LOAD_PROFILE) { $env:LOAD_PROFILE } else { "baseline" }),
  [string]$BackendJwt = $env:BACKEND_JWT,
  [string]$GatewayApiKey = $env:GATEWAY_API_KEY,
  [string]$MetricsScrapeToken = $env:METRICS_SCRAPE_TOKEN,
  [string]$GatewayModel = $(if ($env:GATEWAY_MODEL) { $env:GATEWAY_MODEL } else { "gpt-4o-mini" }),
  [string]$K8sNamespace = $env:K8S_NAMESPACE
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$ResultsDir = Join-Path $RepoRoot "tests\load\results\$Timestamp"
New-Item -ItemType Directory -Path $ResultsDir -Force | Out-Null

function Capture-Metrics {
  param([string]$Phase)

  $backendHeaders = @{}
  if ($MetricsScrapeToken) {
    $backendHeaders["Authorization"] = "Bearer $MetricsScrapeToken"
  }

  try {
    $backendMetrics = Invoke-WebRequest -Uri "$($BackendUrl.TrimEnd('/'))/metrics" -Headers $backendHeaders -TimeoutSec 10 -UseBasicParsing
    Set-Content -Path (Join-Path $ResultsDir "backend-metrics-$Phase.txt") -Value $backendMetrics.Content -Encoding UTF8
  } catch {
    Set-Content -Path (Join-Path $ResultsDir "backend-metrics-$Phase.txt") -Value "# Failed to scrape backend /metrics: $($_.Exception.Message)" -Encoding UTF8
  }

  try {
    $gatewayMetrics = Invoke-WebRequest -Uri "$($AiGatewayUrl.TrimEnd('/'))/metrics" -TimeoutSec 10 -UseBasicParsing
    Set-Content -Path (Join-Path $ResultsDir "gateway-metrics-$Phase.txt") -Value $gatewayMetrics.Content -Encoding UTF8
  } catch {
    Set-Content -Path (Join-Path $ResultsDir "gateway-metrics-$Phase.txt") -Value "# Failed to scrape ai-gateway /metrics: $($_.Exception.Message)" -Encoding UTF8
  }

  if ($K8sNamespace -and (Get-Command kubectl -ErrorAction SilentlyContinue)) {
    try {
      $topOut = kubectl top pods -n $K8sNamespace 2>&1 | Out-String
      Set-Content -Path (Join-Path $ResultsDir "k8s-top-$Phase.txt") -Value $topOut -Encoding UTF8
    } catch {
      Set-Content -Path (Join-Path $ResultsDir "k8s-top-$Phase.txt") -Value "# kubectl top failed: $($_.Exception.Message)" -Encoding UTF8
    }
  }
}

function Extract-MetricValue {
  param([string]$FilePath, [string]$MetricName)
  if (-not (Test-Path $FilePath)) { return "n/a" }
  $line = Select-String -Path $FilePath -Pattern "^$([regex]::Escape($MetricName))(\{.*\})?\s+([0-9eE\.\+\-]+)" | Select-Object -First 1
  if ($line -and $line.Matches.Count -gt 0) {
    return $line.Matches[0].Groups[2].Value
  }
  return "n/a"
}

Write-Host "[1/3] Capturing BEFORE metrics snapshots..." -ForegroundColor Cyan
Capture-Metrics -Phase "before"

Write-Host "[2/3] Running k6 staging suite (profile=$LoadProfile)..." -ForegroundColor Cyan
$k6Cmd = Get-Command k6 -ErrorAction SilentlyContinue
$localK6 = Join-Path $RepoRoot ".tmp\k6\k6.exe"
if (-not $k6Cmd -and (Test-Path $localK6)) {
  $k6Cmd = $localK6
}
$summaryRel = "tests/load/results/$Timestamp/k6-summary.json"
$k6Exit = 0

if ($k6Cmd) {
  $env:BACKEND_URL = $BackendUrl
  $env:AI_GATEWAY_URL = $AiGatewayUrl
  $env:LOAD_PROFILE = $LoadProfile
  $env:BACKEND_JWT = $BackendJwt
  $env:GATEWAY_API_KEY = $GatewayApiKey
  $env:GATEWAY_MODEL = $GatewayModel
  $env:SUMMARY_PATH = (Join-Path $ResultsDir "k6-summary.json")

  & $k6Cmd run (Join-Path $RepoRoot "tests\load\staging-suite.js")
  $k6Exit = $LASTEXITCODE
} else {
  $dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
  if (-not $dockerCmd) {
    throw "Neither k6 nor docker is installed. Install k6 or Docker Desktop to run load tests."
  }

  $dockerArgs = @(
    "run", "--rm",
    "-v", "${RepoRoot}:/work",
    "-w", "/work",
    "-e", "BACKEND_URL=$BackendUrl",
    "-e", "AI_GATEWAY_URL=$AiGatewayUrl",
    "-e", "LOAD_PROFILE=$LoadProfile",
    "-e", "GATEWAY_MODEL=$GatewayModel",
    "-e", "SUMMARY_PATH=/work/$summaryRel"
  )
  if ($BackendJwt) { $dockerArgs += @("-e", "BACKEND_JWT=$BackendJwt") }
  if ($GatewayApiKey) { $dockerArgs += @("-e", "GATEWAY_API_KEY=$GatewayApiKey") }
  $dockerArgs += @("grafana/k6:latest", "run", "/work/tests/load/staging-suite.js")

  & docker @dockerArgs
  $k6Exit = $LASTEXITCODE
}

Write-Host "[3/3] Capturing AFTER metrics snapshots..." -ForegroundColor Cyan
Capture-Metrics -Phase "after"

$beBefore = Join-Path $ResultsDir "backend-metrics-before.txt"
$beAfter = Join-Path $ResultsDir "backend-metrics-after.txt"
$gwBefore = Join-Path $ResultsDir "gateway-metrics-before.txt"
$gwAfter = Join-Path $ResultsDir "gateway-metrics-after.txt"

$report = @"
# Staging Load & Resource Profile ($Timestamp)

- **Profile**: ``$LoadProfile``
- **Backend URL**: ``$BackendUrl``
- **AI Gateway URL**: ``$AiGatewayUrl``
- **k6 Exit Code**: ``$k6Exit``

## apps/backend (Node.js) Resource Delta
| Metric | Before | After |
|---|---|---|
| ``genyxo_process_resident_memory_bytes`` | $(Extract-MetricValue $beBefore "genyxo_process_resident_memory_bytes") | $(Extract-MetricValue $beAfter "genyxo_process_resident_memory_bytes") |
| ``genyxo_nodejs_heap_size_used_bytes`` | $(Extract-MetricValue $beBefore "genyxo_nodejs_heap_size_used_bytes") | $(Extract-MetricValue $beAfter "genyxo_nodejs_heap_size_used_bytes") |
| ``genyxo_nodejs_eventloop_lag_p99_seconds`` | $(Extract-MetricValue $beBefore "genyxo_nodejs_eventloop_lag_p99_seconds") | $(Extract-MetricValue $beAfter "genyxo_nodejs_eventloop_lag_p99_seconds") |
| ``genyxo_process_cpu_seconds_total`` | $(Extract-MetricValue $beBefore "genyxo_process_cpu_seconds_total") | $(Extract-MetricValue $beAfter "genyxo_process_cpu_seconds_total") |

## apps/ai-gateway (Go) Resource Delta
| Metric | Before | After |
|---|---|---|
| ``ai_gateway_heap_alloc_bytes`` | $(Extract-MetricValue $gwBefore "ai_gateway_heap_alloc_bytes") | $(Extract-MetricValue $gwAfter "ai_gateway_heap_alloc_bytes") |
| ``ai_gateway_goroutines`` | $(Extract-MetricValue $gwBefore "ai_gateway_goroutines") | $(Extract-MetricValue $gwAfter "ai_gateway_goroutines") |
| ``ai_gateway_active_streams`` | $(Extract-MetricValue $gwBefore "ai_gateway_active_streams") | $(Extract-MetricValue $gwAfter "ai_gateway_active_streams") |
| ``ai_gateway_cache_entries`` | $(Extract-MetricValue $gwBefore "ai_gateway_cache_entries") | $(Extract-MetricValue $gwAfter "ai_gateway_cache_entries") |
| ``ai_gateway_cache_misses_total`` | $(Extract-MetricValue $gwBefore "ai_gateway_cache_misses_total") | $(Extract-MetricValue $gwAfter "ai_gateway_cache_misses_total") |
"@

$reportPath = Join-Path $ResultsDir "profile-report.md"
Set-Content -Path $reportPath -Value $report -Encoding UTF8
Write-Host "Profile report written to: $reportPath" -ForegroundColor Green

exit $k6Exit
