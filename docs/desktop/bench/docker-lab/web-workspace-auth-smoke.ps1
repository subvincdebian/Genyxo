[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$Project
)
$ErrorActionPreference = 'Stop'
if($Project -notmatch '^genyxo-desktop-lab-[a-z0-9-]{4,32}$'){throw 'Expected a dedicated lab project'}
if((docker context inspect desktop-linux --format '{{.Endpoints.docker.Host}}') -ne 'npipe:////./pipe/dockerDesktopLinuxEngine'){throw 'Not local Docker Desktop'}
$network=$Project+'_isolated'
if((docker --context desktop-linux network inspect $network --format '{{.Internal}}') -ne 'true'){throw 'Expected isolated lab network'}
$ids=@(docker --context desktop-linux ps --quiet --filter "label=com.docker.compose.project=$Project" --filter 'label=com.docker.compose.service=backend')
if($ids.Count -ne 1){throw 'Expected exactly one matching lab backend'}
$id=$ids[0]
$networks=@(docker --context desktop-linux inspect $id --format '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' | Where-Object { $_ })
if($networks.Count -ne 1 -or $networks[0] -cne $network){throw 'Backend has another network'}
if(docker --context desktop-linux port $id){throw 'Lab backend must not have a published port'}
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
Push-Location $repo
try {
    node (Join-Path $PSScriptRoot 'web-workspace-auth-smoke.cjs') --pack |
        docker --context desktop-linux exec -i $id node --unhandled-rejections=strict -
    if($LASTEXITCODE -ne 0){throw 'Disposable Account workspace smoke failed'}
} finally {
    Pop-Location
}
