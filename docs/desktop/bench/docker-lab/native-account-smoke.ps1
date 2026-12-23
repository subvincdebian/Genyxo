# Use from ProjectSite root. The supplied fixture env file must never be a production .env.
param(
 [Parameter(Mandatory=$true)][string]$Project,
 [Parameter(Mandatory=$true)][string]$EnvFile,
 [Parameter(Mandatory=$true)][string]$ComposeFile,
 [Parameter(Mandatory=$true)][string]$BackendComposeFile
)
$ErrorActionPreference = 'Stop'
if($Project -notmatch '^genyxo-desktop-lab-[a-z0-9-]{4,32}$'){throw 'Expected a dedicated lab project'}
if((docker context inspect desktop-linux --format '{{.Endpoints.docker.Host}}') -ne 'npipe:////./pipe/dockerDesktopLinuxEngine'){throw 'Not local Docker Desktop'}
if((docker --context desktop-linux network inspect ($Project+'_isolated') --format '{{.Internal}}') -ne 'true'){throw 'Expected lab internal network'}
$g=@('--context','desktop-linux','compose','--env-file',$EnvFile,'-p',$Project,'-f',$ComposeFile,'-f',$BackendComposeFile)
$id=(docker @g ps -q backend | Select-Object -First 1)
if(!$id){throw 'Lab backend is not running'}
if(docker --context desktop-linux port $id){throw 'Lab backend must not have a published port'}
$data=node -e "const fs=require('node:fs'),ts=require('typescript');const auth='apps/backend/src/auth/native-desktop/';const chat='apps/backend/src/chat/native-reconciliation/';const result={};for(const [dir,name] of [[auth,'lab-account-sessions'],[auth,'native-login'],[auth,'redis-code-store'],[chat,'request-status'],[chat,'workspace-reader']]){const src=fs.readFileSync(dir+name+'.ts','utf8');result[name]=Buffer.from(ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64')}process.stdout.write(JSON.stringify(result));"
if($LASTEXITCODE -ne 0 -or !$data){throw 'Could not compile smoke inputs'}
$script=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'native-account-smoke.cjs'))
("const compiledLab="+$data+";"+[Environment]::NewLine+$script) | docker @g exec -T backend node -
exit $LASTEXITCODE

