[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$BackendImage)
$ErrorActionPreference='Stop'
if((docker context inspect desktop-linux --format '{{.Endpoints.docker.Host}}') -cne 'npipe:////./pipe/dockerDesktopLinuxEngine'){throw 'Not local Docker Desktop'}
$run=[guid]::NewGuid().ToString('N')
$network="genyxo-history-pg-$run"
$ids=@()
$netId=$null
$oldPwd=$env:POSTGRES_PASSWORD
$oldNodePwd=$env:NATIVE_HISTORY_FIXTURE_PASS
$savedEncoding=$OutputEncoding
Push-Location (Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
try{
  foreach($name in @('postgres:16-alpine','redis:7-alpine',$BackendImage)){
    docker --context desktop-linux image inspect $name -f '{{.Id}}' |Out-Null
    if($LASTEXITCODE){throw 'Preexisting test images required'}
  }
  $netId=docker --context desktop-linux network create --internal --label "genyxo.fixture=$run" $network
  if($LASTEXITCODE -or $netId -notmatch '^[a-f0-9]{64}$' -or
     (docker --context desktop-linux network inspect $netId --format '{{.Internal}}') -cne 'true'){throw 'Isolated test network required'}
  $env:POSTGRES_PASSWORD=[guid]::NewGuid().ToString('N')
  $env:NATIVE_HISTORY_FIXTURE_PASS=$env:POSTGRES_PASSWORD
  $pg=docker --context desktop-linux run --pull=never -d --rm --name "$network-db" --network $network --network-alias postgres --label "genyxo.fixture=$run" --tmpfs '/var/lib/postgresql/data:rw,noexec,nosuid,size=256m' -e POSTGRES_USER=genyxo_fixture -e POSTGRES_DB=genyxo_native_history_lab -e POSTGRES_PASSWORD postgres:16-alpine
  if($LASTEXITCODE -or $pg -notmatch '^[a-f0-9]{64}$'){throw 'Temporary PostgreSQL failed to start'}
  $ids+=$pg
  $redis=docker --context desktop-linux run --pull=never -d --rm --name "$network-redis" --network $network --network-alias redis --label "genyxo.fixture=$run" --tmpfs /data redis:7-alpine redis-server --save '""' --appendonly no
  if($LASTEXITCODE -or $redis -notmatch '^[a-f0-9]{64}$'){throw 'Temporary Redis failed to start'}
  $ids+=$redis
  $ready=$false
  for($i=0;$i -lt 60;$i++){
    docker --context desktop-linux exec $pg pg_isready -q -h 127.0.0.1 -d genyxo_native_history_lab -U genyxo_fixture
    if($LASTEXITCODE -eq 0 -and (docker --context desktop-linux exec $redis redis-cli PING) -ceq 'PONG'){$ready=$true;break}
    Start-Sleep 1
  }
  if(!$ready){throw 'Isolated fixtures did not start'}
  $OutputEncoding=[System.Text.UTF8Encoding]::new($false)
  node (Join-Path $PSScriptRoot 'native-consent-http-pack.cjs') --pg-history |
    docker --context desktop-linux run --pull=never --rm -i --name "$network-check" --label "genyxo.fixture=$run" --network $network --entrypoint node -e GENYXO_NATIVE_LAB=1 -e NODE_ENV=test -e DB_TYPE=postgres -e PGHOST=postgres -e PGUSER=genyxo_history_app -e PGDATABASE=genyxo_native_history_lab -e REDISHOST=redis -e NATIVE_HISTORY_FIXTURE_PASS $BackendImage --unhandled-rejections=strict - --web-http
  if($LASTEXITCODE){throw 'PostgreSQL history acceptance failed'}
} finally{
  $OutputEncoding=$savedEncoding
  $env:POSTGRES_PASSWORD=$oldPwd
  $env:NATIVE_HISTORY_FIXTURE_PASS=$oldNodePwd
  foreach($id in $ids){
    if((docker --context desktop-linux inspect $id --format '{{index .Config.Labels "genyxo.fixture"}}') -ceq $run){
      docker --context desktop-linux stop -t 2 $id | Out-Null
    }
  }
  if($netId -match '^[a-f0-9]{64}$' -and (docker --context desktop-linux network inspect $netId --format '{{index .Labels "genyxo.fixture"}}') -ceq $run){
    docker --context desktop-linux network rm $netId |Out-Null
  }
  Pop-Location
}
