[CmdletBinding()]
param(
    [string]$Repository,
    [string]$BackendEnvFile,
    [switch]$FrontendOnly, [switch]$ConfigOnly, [switch]$UseExistingImages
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

$ignore = '["node_modules/", "**/node_modules/", ".git/", ".next/", "**/.next/", "dist/", "**/dist/", ".env", "**/.env", "**/.env.*", "*.log", "**/*.tsbuildinfo"]'
$legacy = @"
services:
  frontend:
    image: genyxo-local-live-frontend:$id
    user: "0:0"
    command:
      - sh
      - -ec
      - |
        chown node:node /app
        exec su -p -s /bin/sh node -c 'exec ./node_modules/.bin/next dev --turbo --hostname 0.0.0.0 --port 3001'
    environment:
      WATCHPACK_POLLING: ""
    volumes: !reset []
    develop:
      watch:
        - action: sync
          path: ./apps/web
          target: /app
          initial_sync: true
          ignore: $ignore
  app:
    image: genyxo-local-live-backend:$id
    user: "0:0"
    command:
      - sh
      - -ec
      - |
        chown node:node /app
        exec su -p -s /bin/sh node -c 'exec npm run start:dev'
    env_file: !override
      - '$backendEnv'
    environment:
      GENYXO_DB_SYNC: "false"
      REDIS_URL: ""
      REDIS_PUBLIC_URL: ""
      REDIS_TLS: "false"
      REDIS_SSL: "false"
      TSC_WATCHFILE: UseFsEvents
      TSC_WATCHDIRECTORY: UseFsEvents
    volumes: !reset []
    develop:
      watch:
        - action: sync
          path: ./apps/backend
          target: /app
          initial_sync: true
          ignore: $ignore
"@

$revision = ''
if ((Get-Command git -ErrorAction SilentlyContinue) -and (Test-Path (Join-Path $root '.git'))) {
    $revision = git -C $root rev-parse --short=12 HEAD
}
$workspace = @"
services:
  frontend:
    image: genyxo-workspace-live:$id
    build:
      context: .
      dockerfile: Dockerfile.live
    working_dir: /app
    entrypoint: []
    command:
      - sh
      - -ec
      - |
        # Dependencies are immutable for the life of this container. Compose
        # watches source only, and a rebuilt image starts without this marker.
        if [ ! -f /tmp/genyxo-web-installed ] || [ ! -x apps/web/node_modules/.bin/next ]; then
          corepack pnpm install --frozen-lockfile --filter genyxo-frontend...
          touch /tmp/genyxo-web-installed
        fi
        cd apps/web
        # Compile common routes once while the backend starts. Drain responses
        # sequentially to avoid parallel compiler spikes on small WSL machines.
        node --input-type=module -e '
          const base = "http://127.0.0.1:3001";
          // Initial Compose sync can restart Next while the first request runs.
          const signal = AbortSignal.timeout(120000);
          for (const route of ["/", "/profile", "/chat"]) {
            for (let attempt = 0; ; attempt++) {
              try {
                const res = await fetch(base + route, { redirect: "manual", signal });
                await res.arrayBuffer();
                console.log("[warmup]", route, res.status);
                break;
              } catch (error) {
                if (signal.aborted || attempt >= 20) {
                  console.warn("[warmup]", route, error.message);
                  process.exit(0);
                }
                await new Promise(resolve => setTimeout(resolve, 1000));
              }
            }
          }
        ' &
        exec node node_modules/next/dist/bin/next dev --turbopack --hostname 0.0.0.0 --port 3001
    environment:
      WATCHPACK_POLLING: ""
      GENYXO_NEXT_DIST_DIR: ".next-docker"
      RAYON_NUM_THREADS: "2"
      GENYXO_REVISION: "$revision"
      NEXT_TELEMETRY_DISABLED: "1"
      HUSKY: "0"
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3001/api/health').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"]
      interval: 10s
      start_period: 180s
      retries: 6
    volumes: !reset []
    develop:
      watch:
        # Watch source roots only. Never import host Next caches, test
        # results or package installations into the running dev server.
        - action: sync
          path: ./apps/web/src
          target: /app/apps/web/src
          initial_sync: true
          ignore: $ignore
        - action: sync
          path: ./apps/web/app
          target: /app/apps/web/app
          initial_sync: true
          ignore: $ignore
        - action: sync
          path: ./apps/web/public
          target: /app/apps/web/public
          initial_sync: true
          ignore: $ignore
        - action: sync
          path: ./packages/ui/src
          target: /app/packages/ui/src
          initial_sync: true
          ignore: $ignore
        - action: sync
          path: ./apps/web/proxy.ts
          target: /app/apps/web/proxy.ts
          initial_sync: true
        - action: sync
          path: ./apps/web/next.config.ts
          target: /app/apps/web/next.config.ts
          initial_sync: true
  app:
    image: genyxo-workspace-live:$id
    build:
      context: .
      dockerfile: Dockerfile.live
    working_dir: /app
    entrypoint: []
    command:
      - sh
      - -ec
      - |
        corepack pnpm install --frozen-lockfile --filter subscription-api-backend...
        corepack pnpm --filter @genyxo/db --filter @genyxo/contracts build
        corepack pnpm --filter subscription-api-backend run db:migrate
        exec corepack pnpm --filter subscription-api-backend run start:dev
    env_file: !override
      - '$backendEnv'
    environment:
      # Never let a developer's .env redirect automatic migrations to a remote DB.
      DB_TYPE: "mysql"
      MYSQLHOST: "mysql"
      MYSQLPORT: "3306"
      MYSQLDATABASE: "genyxo"
      DATABASE_URL: ""
      MYSQL_TIDB_HOST: ""
      MYSQL_REPLICA_HOST: ""
      GENYXO_DB_SYNC: "false"
      REDIS_URL: ""
      REDIS_PUBLIC_URL: ""
      REDIS_TLS: "false"
      REDIS_SSL: "false"
      HUSKY: "0"
      TSC_WATCHFILE: UseFsEvents
      TSC_WATCHDIRECTORY: UseFsEvents
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/health/liveness').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"]
      interval: 10s
      start_period: 360s
      retries: 6
    volumes: !reset []
    develop:
      watch:
        - action: sync+restart
          path: ./packages
          target: /app/packages
          initial_sync: true
          ignore: $ignore
        - action: sync
          path: ./apps/backend
          target: /app/apps/backend
          initial_sync: true
          ignore: ["packages/", "node_modules/", "**/node_modules/", ".git/", ".next/", "**/.next/", "dist/", "**/dist/", ".env", "**/.env", "**/.env.*", "*.log", "**/*.tsbuildinfo"]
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
    $name = if ($service -eq "mailpit") { "genyxo-mailpit" } else { "genyxo-$service-dev" }
    $state = docker ps -a --filter "name=^${name}$" --format '{{.State}}'
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    if (-not $state) {
        docker @composeArgs up -d --wait $service
    } elseif ($state -ne 'running') {
        docker start $name
    } else {
        continue
    }
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
# There is one local stack. A watcher from another checkout must stop before
# these containers are replaced, or it can continue syncing that checkout.
Get-CimInstance Win32_Process -Filter "Name = 'docker-compose.exe'" |
    Where-Object {
        $_.CommandLine -match '\bwatch\s+--no-up\b' -and
        $_.CommandLine -match '\bgenyxo-dev-stack\b' -and
        $_.CommandLine -match 'GenyxoDocker[\\/](live-|watch-|compose\.override)'
    } | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
# A checkout from before the workspace migration can use the existing backend.
if ($FrontendOnly) { $services = @('frontend') }
$buildFlag = if ($UseExistingImages) { '--no-build' } else { '--build' }
docker @composeArgs up -d --no-deps $buildFlag --wait --wait-timeout 480 @services
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Live source: $root"
Write-Host 'Open http://localhost:3001. Keep this window open for source sync.'
docker @composeArgs watch --no-up @services
exit $LASTEXITCODE
