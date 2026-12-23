param(
    [Parameter(Mandatory=$true)]
    [ValidatePattern('^genyxo-desktop-lab-[a-f0-9]{8,16}$')]
    [string]$Project
)
$ErrorActionPreference = 'Stop'
$OutputEncoding = [Text.UTF8Encoding]::new($false)
$backend = "$Project-backend-1"
$mysql = "$Project-mysql-1"
$network = $Project + '_isolated'
$internal = & docker --context desktop-linux network inspect $network --format '{{.Internal}}'
if ($LASTEXITCODE -ne 0 -or $internal -ne 'true') { throw 'Lab network is not internal.' }
foreach ($container in @($backend, $mysql)) {
    $json = & docker --context desktop-linux inspect $container --format '{{json .NetworkSettings.Networks}}'
    if ($LASTEXITCODE -ne 0) { throw 'Lab container inspection failed.' }
    $membership = $json | ConvertFrom-Json
    $names = @($membership.PSObject.Properties.Name)
    if ($names.Count -ne 1 -or $names[0] -ne $network) { throw 'Unexpected lab container network membership.' }
    $bindingsJson = & docker --context desktop-linux inspect $container --format '{{json .NetworkSettings.Ports}}'
    if ($LASTEXITCODE -ne 0) { throw 'Lab port inspection failed.' }
    $bindings = $bindingsJson | ConvertFrom-Json
    foreach ($port in @($bindings.PSObject.Properties)) {
        if ($null -ne $port.Value -and @($port.Value).Count -ne 0) { throw 'Published host ports are prohibited.' }
    }
}
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
$source = Join-Path $repo 'apps/backend/src/chat/scheduled/scheduled.service.ts'
$compile = @"
const {readFileSync} = require('node:fs');
const path = require('node:path');
const source = process.argv[2];
const ts = require(require.resolve('typescript', {paths:[path.dirname(source)]}));
const result = ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: {module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022,
    experimentalDecorators:true, emitDecoratorMetadata:true},
});
process.stdout.write(Buffer.from(result.outputText, 'utf8').toString('base64'));
"@
$compiled = $compile | node - $source
if ($LASTEXITCODE -ne 0 -or $compiled -notmatch '\A[A-Za-z0-9+/=]+\z') {
    throw 'Could not compile current ScheduledService for the isolated fixture.'
}
$smoke = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'scheduled-lease-mysql-smoke.cjs'))
("const compiledScheduledService = '$compiled';" + [Environment]::NewLine + $smoke) |
    & docker --context desktop-linux exec -i $backend node -
if ($LASTEXITCODE -ne 0) { throw 'Scheduled lease fixture failed.' }
