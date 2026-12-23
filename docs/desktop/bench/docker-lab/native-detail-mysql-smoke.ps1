# Run from any directory, with Docker Desktop and the mysql:8.4 image already available.
# No port, network, checkout mounts, .env, existing database or account credentials.
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
$context=docker context show
$endpoint=docker context inspect desktop-linux --format '{{ .Endpoints.docker.Host }}'
if($context -ne 'desktop-linux' -or $endpoint -ne 'npipe:////./pipe/dockerDesktopLinuxEngine'){ throw 'Not a local Docker Desktop context' }
$name='genyxo-native-readtest-'+[guid]::NewGuid().ToString('n')
$cid=docker --context desktop-linux run --pull never --rm -d --name $name --network none --tmpfs /var/lib/mysql --tmpfs /var/run/mysqld --label genyxo.local-test=native-detail -e MYSQL_ALLOW_EMPTY_PASSWORD=yes mysql:8.4 --skip-networking
if($LASTEXITCODE -ne 0 -or $cid -notmatch '^[0-9a-f]{64}$'){ throw 'Disposable mysql start failed' }
try {
  $ready=$false
  for($i=0;$i -lt 120;$i++){
    # PID 1 may have exec'd mysqld just before its final socket becomes ready.
    # PowerShell 5 treats transient native stderr as an exception under Stop.
    try {
      $ErrorActionPreference='Continue'
      $proc=docker --context desktop-linux exec $cid cat /proc/1/comm 2>$null
      if($LASTEXITCODE -eq 0 -and $proc -eq 'mysqld'){
        $one=docker --context desktop-linux exec $cid mysql --protocol=SOCKET -uroot -NB -e 'SELECT 1' 2>$null
        $ready=($LASTEXITCODE -eq 0 -and $one -eq '1')
      }
    } finally { $ErrorActionPreference='Stop' }
    if($ready){ break }
    Start-Sleep -Seconds 1
  }
  if(-not $ready){throw 'Fixture mysql never ready'}
  $src=[IO.File]::ReadAllText((Join-Path $repo 'apps/backend/src/chat/native-reconciliation/native-conversation-detail.ts'))
  $match=[regex]::Match($src,'(?s)const query = `(?<cmd>.*?)`;')
  if(-not $match.Success){throw 'SELECT not found'}
  $select=$match.Groups['cmd'].Value.Replace("'","''")
  $id='a1234567-aaaa-4aaa-8aaa-0123456789ab'
  $sql=@"
CREATE DATABASE synthetic; USE synthetic;
CREATE TABLE conversation(id INT PRIMARY KEY,publicId CHAR(36),userId INT,projectId INT NULL,archivedAt DATETIME NULL);
CREATE TABLE messages(id INT PRIMARY KEY,conversationId INT,userId INT,type VARCHAR(16),sender VARCHAR(16),alternativeToMessageId INT NULL,content MEDIUMTEXT);
INSERT INTO conversation VALUES(1,'$id',41,NULL,NULL);
INSERT INTO messages VALUES(1,1,41,'text','user',NULL,'approved'),(2,1,99,'text','user',NULL,'unrelated'),(3,1,41,'video','bot',NULL,'media'),(4,1,41,'text','bot',1,'alternative');
PREPARE q FROM '$select'; SET @n=5,@u=41,@p='$id',@limit=26; EXECUTE q USING @n,@u,@p,@limit;
UPDATE conversation SET projectId=4 WHERE id=1; EXECUTE q USING @n,@u,@p,@limit;
UPDATE conversation SET projectId=NULL,userId=99 WHERE id=1; EXECUTE q USING @n,@u,@p,@limit;
UPDATE conversation SET projectId=NULL,userId=41,archivedAt=NOW() WHERE id=1; EXECUTE q USING @n,@u,@p,@limit;
DEALLOCATE PREPARE q;
"@
  $out=$sql | docker --context desktop-linux exec -i $cid mysql --protocol=SOCKET -uroot -NB
  if($LASTEXITCODE -ne 0 -or @($out).Count -ne 1 -or $out -ne ($id+[char]9+'1'+[char]9+'user'+[char]9+'appro')){ throw 'Unexpected fixture result' }
  Write-Output 'MySQL 8.4 socket-only prepared SELECT passed: own/classic/truncated text only; project, foreign owner, archive denied'
} finally { docker --context desktop-linux stop -t 3 $cid | Out-Null; if($LASTEXITCODE -ne 0){throw 'Fixture cleanup failed'}; Write-Output 'Removed disposable tmpfs-only container' }
