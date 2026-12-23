# Run only against the isolated backend of a dedicated Genyxo Docker lab.
param(
 [Parameter(Mandatory=$true)][string]$Project,
 [Parameter(Mandatory=$true)][string]$EnvFile,
 [string]$ComposeFile=(Join-Path $PSScriptRoot 'compose.yml'),
 [string]$BackendComposeFile=(Join-Path $PSScriptRoot 'backend.yml')
)
$ErrorActionPreference = 'Stop'
if($Project -notmatch '^genyxo-desktop-lab-[a-z0-9-]{4,32}$'){throw 'Expected a dedicated lab project'}
if((docker context inspect desktop-linux --format '{{.Endpoints.docker.Host}}') -ne 'npipe:////./pipe/dockerDesktopLinuxEngine'){throw 'Not local Docker Desktop'}
$network=$Project+'_isolated'
if((docker --context desktop-linux network inspect $network --format '{{.Internal}}') -ne 'true'){throw 'Expected lab internal network'}
$g=@('--context','desktop-linux','compose','--env-file',$EnvFile,'-p',$Project,'-f',$ComposeFile,'-f',$BackendComposeFile)
$id=@(docker @g ps -q backend)
if($LASTEXITCODE -ne 0 -or $id.Count -ne 1){throw 'Expected one lab backend container'}
$actual=docker --context desktop-linux inspect --format '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' $id[0]
if($LASTEXITCODE -ne 0 -or (@($actual | Where-Object {$_}).Count -ne 1) -or $actual.Trim() -ne $network){throw 'Backend must only use the internal lab network'}
$ports=docker --context desktop-linux port $id[0]
if($LASTEXITCODE -ne 0 -or $ports){throw 'Lab backend must not have a published port'}
Push-Location (Join-Path $PSScriptRoot '../../../..')
try {
 $data=node -e "const fs=require('node:fs'),ts=require('typescript');const input=fs.readFileSync('apps/backend/src/temporal/scheduled-worker-execution.ts','utf8');const out=ts.transpileModule(input,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;process.stdout.write(Buffer.from(out).toString('base64'));"
 if($LASTEXITCODE -ne 0 -or !$data){throw 'Could not compile the smoke input'}
} finally { Pop-Location }
$script=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'scheduled-delivery-smoke.cjs'))
("const compiledDelivery='"+$data+"';"+[Environment]::NewLine+$script) | docker @g exec -T backend node -
exit $LASTEXITCODE
