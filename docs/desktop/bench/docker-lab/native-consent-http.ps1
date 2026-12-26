[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$Project)
$ErrorActionPreference='Stop'
if ($Project -notmatch '^genyxo-desktop-lab-[a-z0-9-]{4,32}$') {throw 'Expected dedicated Desktop lab'}
if ((docker context inspect desktop-linux --format '{{.Endpoints.docker.Host}}') -cne 'npipe:////./pipe/dockerDesktopLinuxEngine') {throw 'Expected local Docker Desktop'}
$network=$Project+'_isolated'
$target=$Project+'-native-sidecar'
function InspectField($id,$template) {
    $result=docker --context desktop-linux inspect -f $template $id
    if ($LASTEXITCODE -ne 0){throw 'Missing lab container'}
    return $result
}
if ((docker --context desktop-linux network inspect --format '{{.Internal}}' $network) -cne 'true') {throw 'Expected internal network'}
foreach ($id in @($target,($Project+'-backend-1'),($Project+'-mysql-1'),($Project+'-redis-1'))) {
    if ((InspectField $id '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}}{{end}}') -cne $network -or
        (InspectField $id '{{.State.Running}}') -cne 'true' -or (docker --context desktop-linux port $id)) {throw 'Expected running no-port lab'}
    if ($id -eq $target) {
       if ((InspectField $id '{{index .Config.Labels "org.genyxo.role"}}') -cne 'disposable-native-desktop-lab') {throw 'Unexpected native container'}
    } elseif ((InspectField $id '{{index .Config.Labels "com.docker.compose.project"}}') -cne $Project) {throw 'Unexpected Account infrastructure'}
}
Push-Location (Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
try {
    node (Join-Path $PSScriptRoot 'native-consent-http-pack.cjs') | docker --context desktop-linux exec -i $target node --unhandled-rejections=strict - --web-http
    if ($LASTEXITCODE -ne 0) {throw 'Isolated Account consent HTTP check failed'}
} finally {Pop-Location}
