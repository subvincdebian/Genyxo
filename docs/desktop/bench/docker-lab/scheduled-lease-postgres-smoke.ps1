[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$BackendImage
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
$nodeSmoke = Join-Path $PSScriptRoot 'scheduled-lease-postgres-smoke.cjs'
$postgresImage = 'postgres:16-alpine'
$name = 'genyxo-p15-pg-' + [guid]::NewGuid().ToString('N').Substring(0, 10)
$nodeName = "$name-node"
$password = [guid]::NewGuid().ToString('N')
$oldFixturePassword = $env:P15_SMOKE_PASSWORD
$oldPostgresPassword = $env:POSTGRES_PASSWORD

Push-Location $repoRoot
try {
    # Both images must already exist; the wrapper never pulls or reads an env file.
    docker image inspect $postgresImage $BackendImage | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'A required local PostgreSQL or backend image is missing.' }

    $env:P15_SMOKE_PASSWORD = $password
    $env:POSTGRES_PASSWORD = $password
    docker run --pull=never --detach --rm --name $name --network none `
        --label genyxo.synthetic=p15-postgres-lease `
        --tmpfs '/var/lib/postgresql/data:rw,noexec,nosuid,size=256m' `
        -e 'POSTGRES_USER=genyxo_fixture' -e 'POSTGRES_DB=genyxo_lease_smoke' `
        -e POSTGRES_PASSWORD $postgresImage | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'The disposable PostgreSQL container did not start.' }

    $ready = $false
    for ($i = 0; $i -lt 45; $i++) {
        docker exec $name pg_isready -q -h 127.0.0.1 -d genyxo_lease_smoke -U genyxo_fixture
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'The disposable PostgreSQL instance did not become ready.' }

    node $nodeSmoke --pack | docker run --pull=never --rm -i --name $nodeName `
        --network "container:$name" --label genyxo.synthetic=p15-postgres-lease `
        -e 'NODE_ENV=test' -e P15_SMOKE_PASSWORD --entrypoint node $BackendImage --unhandled-rejections=strict -
    if ($LASTEXITCODE -ne 0) { throw 'The PostgreSQL lease smoke failed.' }
} finally {
    $ErrorActionPreference = 'Continue'
    docker rm -f $nodeName 2>$null | Out-Null
    docker rm -f -v $name 2>$null | Out-Null
    $env:P15_SMOKE_PASSWORD = $oldFixturePassword
    $env:POSTGRES_PASSWORD = $oldPostgresPassword
    Pop-Location
}
