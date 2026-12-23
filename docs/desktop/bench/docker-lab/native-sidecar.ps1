# Starts exactly one user-approved native QA sidecar; never replaces existing services.
param(
    [Parameter(Mandatory=$true)][string]$Project,
    [Parameter(Mandatory=$true)][string]$EnvFile,
    [Parameter(Mandatory=$true)][string]$ComposeFile,
    [Parameter(Mandatory=$true)][string]$BackendComposeFile,
    [Parameter(Mandatory=$true)][string]$CertFile,
    [Parameter(Mandatory=$true)][string]$KeyFile,
    [switch]$Start,
    [switch]$RelayOnly = $true
)
$ErrorActionPreference='Stop'
if($Project -notmatch '^genyxo-desktop-lab-[a-z0-9-]{4,32}$'){throw 'Expected a dedicated lab Compose project'}
if(!$RelayOnly){throw 'Docker port publication is disabled; use the dedicated IPv4 loopback TLS relay'}
if((docker context inspect desktop-linux --format '{{.Endpoints.docker.Host}}') -ne 'npipe:////./pipe/dockerDesktopLinuxEngine'){
    throw 'Not the local Docker Desktop Linux engine'
}
$network=$Project+'_isolated'
if((docker --context desktop-linux network inspect $network --format '{{.Internal}}') -ne 'true'){
    throw 'Expected the existing internal, lab-only Docker network'
}
$fixture=(Get-Item -LiteralPath $EnvFile).FullName
if([IO.Path]::GetFileName($fixture) -eq '.env'){throw 'Explicit synthetic lab environment file required'}
$compose=@('--context','desktop-linux','compose','--env-file',$fixture,'-p',$Project,'-f',$ComposeFile,'-f',$BackendComposeFile)
$backendIds=@(docker @compose ps -q backend | Where-Object {$_})
if($LASTEXITCODE -ne 0 -or $backendIds.Count -ne 1){throw 'Expected exactly one running lab Account'}
$backend=$backendIds[0]
if(docker --context desktop-linux port $backend){throw 'The existing Account lab must not have published ports'}
$label=docker --context desktop-linux inspect $backend --format '{{index .Config.Labels "com.docker.compose.project"}}'
if($LASTEXITCODE -ne 0 -or $label -ne $Project){throw 'Unexpected Account project label'}
$image=docker --context desktop-linux inspect $backend --format '{{.Image}}'
if($LASTEXITCODE -ne 0 -or $image -notmatch '^sha256:[a-f0-9]{64}$'){throw 'Existing disposable backend image not available'}
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../../..')).Path
$auth=(Resolve-Path -LiteralPath (Join-Path $root 'apps/backend/dist/auth/native-desktop')).Path
$chat=(Resolve-Path -LiteralPath (Join-Path $root 'apps/backend/dist/chat/native-reconciliation/native-chat-lab.js')).Path
$cert=(Get-Item -LiteralPath $CertFile).FullName
$key=(Get-Item -LiteralPath $KeyFile).FullName
if(!(Test-Path -LiteralPath (Join-Path $auth 'native-lab-entry.js') -PathType Leaf)){
    throw 'Compile the current backend in ProjectSite before starting the sidecar'
}
foreach($path in @($auth,$chat,$cert,$key)){
    if($path -match '[,\r\n]'){throw 'Unsupported bind mount path'}
}
if(!$Start){
    Write-Output 'Preflight only. Network, image, compiled lab files and TLS files found; no container started.'
    exit 0
}
$name=$Project+'-native-sidecar'
$existing=docker --context desktop-linux ps -a --filter "name=^/$name$" --format '{{.Names}}'
if($existing){throw 'A native lab sidecar already exists; the launcher never replaces it'}

# Pass just the three scoped values via the process environment, never via
# command arguments or an extra plaintext dotenv file. No root password.
$names=@('LAB_MYSQL_PASSWORD','LAB_REDIS_PASSWORD','LAB_JWT_SECRET')
$values=@{}
foreach($line in [IO.File]::ReadAllLines($fixture)){
    if($line -match '^(LAB_MYSQL_PASSWORD|LAB_REDIS_PASSWORD|LAB_JWT_SECRET)=([A-Za-z0-9_-]{24,256})$'){
        if($values.ContainsKey($Matches[1])){throw 'Duplicate synthetic lab credential'}
        $values[$Matches[1]]=$Matches[2]
    }
}
if($values.Count -ne 3){throw 'Expected three generated lab-only password/secret values'}
$prior=@{}
foreach($n in $names){
    $prior[$n]=[Environment]::GetEnvironmentVariable($n,'Process')
    [Environment]::SetEnvironmentVariable($n,$values[$n],'Process')
}
try {
    $args=@(
        '--context','desktop-linux','run','--detach','--pull','never',
        '--name',$name,'--network',$network,
        '--label','org.genyxo.role=disposable-native-desktop-lab',
        '--read-only','--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=32m',
        '--pids-limit','96','--memory','512m','--cap-drop','ALL',
        '--security-opt','no-new-privileges:true','--no-healthcheck',
        '--env','GENYXO_NATIVE_LAB=1','--env','NODE_ENV=test',
        '--env','DB_TYPE=mysql','--env','MYSQLHOST=mysql','--env','MYSQLDATABASE=genyxo_desktop_lab',
        '--env','MYSQLUSER=genyxo_lab','--env','REDISHOST=redis',
        '--env','LAB_MYSQL_PASSWORD','--env','LAB_REDIS_PASSWORD','--env','LAB_JWT_SECRET',
        '--env','GENYXO_NATIVE_LAB_TLS_CERT=/run/genyxo-native-lab/server.pem',
        '--env','GENYXO_NATIVE_LAB_TLS_KEY=/run/genyxo-native-lab/server.key',
        '--mount',"type=bind,source=$auth,target=/app/apps/backend/dist/auth/native-desktop,readonly",
        '--mount',"type=bind,source=$chat,target=/app/apps/backend/dist/chat/native-reconciliation/native-chat-lab.js,readonly",
        '--mount',"type=bind,source=$cert,target=/run/genyxo-native-lab/server.pem,readonly",
        '--mount',"type=bind,source=$key,target=/run/genyxo-native-lab/server.key,readonly",
        $image,'node','--max-old-space-size=192','dist/auth/native-desktop/native-lab-entry.js'
    )
    docker @args | Out-Null
    if($LASTEXITCODE -ne 0){throw 'Could not start the disposable native lab sidecar'}
    Write-Output ('Started dedicated sidecar '+$name+' with no published ports; start the pinned IPv4 TLS relay before opening Desktop.')
} finally {
    foreach($n in $names){[Environment]::SetEnvironmentVariable($n,$prior[$n],'Process')}
}
