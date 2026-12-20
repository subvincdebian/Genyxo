[CmdletBinding()]
param(
    [string]$Repository,
    [string]$BackendEnvFile,
    [switch]$FrontendOnly, [switch]$ConfigOnly
)

$ErrorActionPreference = 'Stop'
if (-not $Repository) { $Repository = Split-Path -Parent $PSScriptRoot }
$root = (Resolve-Path -LiteralPath $Repository).Path
$project = 'genyxo-dev-stack'
$base = Join-Path $root 'docker-compose.dev.yml'
$local = Join-Path $root 'docker-compose.local.yml'
if (-not (Test-Path -LiteralPath $base) -or -not (Test-Path -LiteralPath $local)) {
    throw "Genyxo Compose files are missing in $root"
}
if (-not $BackendEnvFile) {
    $BackendEnvFile = Join-Path $root 'apps/backend/.env'
    if (-not (Test-Path -LiteralPath $BackendEnvFile)) {
        $BackendEnvFile = Join-Path (Split-Path -Parent $root) 'HostAISite/apps/backend/.env'
    }
}
$backendEnv = (Resolve-Path -LiteralPath $BackendEnvFile).Path.Replace('\', '/').Replace("'", "''")
$cfgDir = Join-Path $env:LOCALAPPDATA 'GenyxoDocker'
New-Item -ItemType Directory -Path $cfgDir -Force | Out-Null
$hash = [Security.Cryptography.SHA256]::Create()
try {
    $id = [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($root))).Replace('-', '').Substring(0, 12).ToLowerInvariant()
} finally {
    $hash.Dispose()
}
$override = Join-Path $cfgDir "live-$id.yml"
$monorepo = Test-Path -LiteralPath (Join-Path $root 'pnpm-workspace.yaml')

$legacy = @"
services:
  frontend:
    image: genyxo-local-live-frontend:$id
    environment:
      WATCHPACK_POLLING: "250"
    volumes:
      - ./:/workspace:ro
  app:
    image: genyxo-local-live-backend:$id
    env_file: !override
      - '$backendEnv'
    environment:
      GENYXO_DB_SYNC: "false"
    volumes:
      - ./:/workspace:ro
"@

$workspace = @"
services:
  frontend:
    image: node:24-bookworm
    build: !reset null
    working_dir: /workspace
    entrypoint: []
    command:
      - sh
      - -ec
      - |
        corepack pnpm install --frozen-lockfile --filter genyxo-frontend...
        exec corepack pnpm --filter genyxo-frontend exec next dev --webpack --hostname 0.0.0.0 --port 3001
    environment:
      WATCHPACK_POLLING: "250"
      NEXT_TELEMETRY_DISABLED: "1"
      HUSKY: "0"
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3001/api/health').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"]
      interval: 10s
      start_period: 180s
      retries: 6
    volumes: !override
      - ./:/workspace
      - /workspace/node_modules
      - /workspace/apps/web/node_modules
      - /workspace/apps/web/.next
      - /workspace/packages/ui/node_modules
      - /workspace/packages/contracts/node_modules
      - /workspace/packages/config/node_modules
  app:
    image: node:24-bookworm
    build: !reset null
    working_dir: /workspace
    entrypoint: []
    command:
      - sh
      - -ec
      - |
        corepack pnpm install --frozen-lockfile --filter subscription-api-backend...
        corepack pnpm --filter @genyxo/db --filter @genyxo/contracts build
        exec corepack pnpm --filter subscription-api-backend run start:dev
    env_file: !override
      - '$backendEnv'
    environment:
      GENYXO_DB_SYNC: "false"
      HUSKY: "0"
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/health/liveness').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"]
      interval: 10s
      start_period: 180s
      retries: 6
    volumes: !override
      - ./:/workspace
      - /workspace/node_modules
      - /workspace/apps/backend/node_modules
      - /workspace/packages/db/node_modules
      - /workspace/packages/contracts/node_modules
      - /workspace/packages/config/node_modules
  workers:
    env_file: !override
      - '$backendEnv'
  temporal:
    image: temporalio/temporal@sha256:6a61f3ebaed5f315cec908d140fc2837d2f81ff8bacd006cbbcb9ad7285ed1fa
"@

if ($monorepo) { Set-Content -LiteralPath $override -Value $workspace -Encoding UTF8 }
else { Set-Content -LiteralPath $override -Value $legacy -Encoding UTF8 }

$composeArgs = @('compose', '-p', $project, '-f', $base, '-f', $local, '-f', $override)
$services = @('app', 'frontend')
docker @composeArgs config --quiet
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if ($ConfigOnly) {
    Write-Output $override
    return
}
foreach ($service in @('mysql', 'redis', 'mailpit')) {
    $name = "genyxo-$service-dev"
    $running = docker inspect --format '{{.State.Running}}' $name 2>$null
    if ($LASTEXITCODE -ne 0) {
        docker @composeArgs up -d --wait $service
    } elseif ($running -ne 'true') {
        docker start $name
    } else {
        continue
    }
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
# A checkout from before the workspace migration can use the existing backend.
if ($FrontendOnly) { $services = @('frontend') }
docker @composeArgs up -d --no-deps --build --wait --wait-timeout 360 @services
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Live source: $root"
Write-Host 'Open http://localhost:3001. Next.js uses Fast Refresh while the browser tab is open.'
