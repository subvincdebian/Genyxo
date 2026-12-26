param([string]$Root=(Resolve-Path (Join-Path $PSScriptRoot "../../../..")).Path,[string]$OpenSsl="openssl")
$ErrorActionPreference='Stop'
$img='nginx:1.31-alpine3.24'
$openssl=$OpenSsl
$base=(Get-Item -LiteralPath $env:TEMP -Force).FullName
$tag='genyxo-ingress-test-'+[guid]::NewGuid().ToString('N')
$temp=Join-Path $base $tag
$null=New-Item -Type Directory "$temp/conf.d","$temp/snippets","$temp/ssl" -Force
$id=$null
$probe=@(
  'events {}'
  'http {'
  '    include /qa/native-referrer-map.conf;'
  '    server {'
  '        listen 127.0.0.1:8081;'
  '        location / {'
  '            add_header Referrer-Policy $http_x_qa_referrer always;'
  '            return 200 "synthetic fixture";'
  '        }'
  '    }'
  '    server {'
  '        listen 8080;'
  '        include /etc/nginx/snippets/security-headers.conf;'
  '        location / {'
  '            proxy_pass http://127.0.0.1:8081;'
  '        }'
  '    }'
  '}'
) -join [Environment]::NewLine
function WriteUtf([string]$File,[string]$Text){[IO.File]::WriteAllText($File,$Text,[Text.UTF8Encoding]::new($false))}
function Must{if($LASTEXITCODE -ne 0){throw "Native command failed: $LASTEXITCODE"}}
try{
 $d=[IO.File]::ReadAllText((Join-Path $Root 'nginx/conf.d/default.conf'))
 $s=[IO.File]::ReadAllText((Join-Path $Root 'nginx/snippets/security-headers.conf'))
   if(!$d.Contains('$genyxo_referrer_policy') -or !$s.Contains('$genyxo_referrer_policy')){throw 'Tree ingress patch missing'}
   $mapping=[regex]::Match($d,'(?ms)^map "\$request_method:\$request_uri:\$upstream_http_referrer_policy" \$genyxo_referrer_policy \{.*?^\}').Value
   if(!$mapping){throw 'Tree map missing'}
 WriteUtf "$temp/conf.d/default.conf" $d;WriteUtf "$temp/snippets/security-headers.conf" $s
 WriteUtf "$temp/native-referrer-map.conf" $mapping;WriteUtf "$temp/probe.conf" $probe
 & $openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1 -keyout "$temp/ssl/key.pem" -out "$temp/ssl/cert.pem" 2>$null;Must
 docker run --rm --network none --entrypoint nginx --mount "type=bind,source=$Root/nginx/nginx.conf,target=/etc/nginx/nginx.conf,readonly" --mount "type=bind,source=$temp/conf.d,target=/etc/nginx/conf.d,readonly" --mount "type=bind,source=$temp/snippets,target=/etc/nginx/snippets,readonly" --mount "type=bind,source=$temp/ssl,target=/etc/nginx/ssl,readonly" $img -t;Must
 $id=(docker run -d --rm --name $tag -p '127.0.0.1::8080' --entrypoint nginx --mount "type=bind,source=$temp,target=/qa,readonly" --mount "type=bind,source=$temp/snippets,target=/etc/nginx/snippets,readonly" $img -c /qa/probe.conf -g 'daemon off;').Trim();Must
 if($id -notmatch '^[a-f0-9]{64}$'){throw 'No isolated container ID'}
 $hostPort=(docker port $id 8080/tcp).Trim();Must
 if($hostPort -notmatch '^127\.0\.0\.1:(\d+)$'){throw 'Not loopback scoped'}
 $origin="http://127.0.0.1:$($Matches[1])"
 $loc='T'*43
 $decision="/api/auth/native/browser/$loc/decision"
 function AssertPolicy([string]$m,[string]$uri,[string]$upstream,[string]$wanted) {
  $params=@{Uri="$origin$uri"; Method=$m; TimeoutSec=5; NoProxy=$true}
  if($upstream){$params.Headers=@{'X-QA-Referrer'=$upstream}}
  $res=Invoke-WebRequest @params
  $effective=($res.Headers['Referrer-Policy'] -join ', ').Trim()
  if($effective -cne $wanted){throw "$m $uri -> '$effective', expected '$wanted'"}
 }
 $dflt='strict-origin-when-cross-origin'
 AssertPolicy 'POST' $decision 'origin' 'origin'
 AssertPolicy 'POST' $decision 'no-referrer' 'no-referrer'
 AssertPolicy 'POST' $decision '' $dflt
 AssertPolicy 'POST' $decision 'unsafe-url' "unsafe-url, $dflt"
 AssertPolicy 'GET' $decision 'origin' "origin, $dflt"
 AssertPolicy 'POST' "$decision/" 'origin' "origin, $dflt"
 AssertPolicy 'POST' "${decision}?x=y" 'origin' "origin, $dflt"
 AssertPolicy 'POST' ($decision.Replace('/decision','/Decision')) 'origin' "origin, $dflt"
 AssertPolicy 'POST' ($decision.Replace('/api/','/API/')) 'origin' "origin, $dflt"
 AssertPolicy 'POST' ($decision.Replace($loc,$loc.Substring(1))) 'origin' "origin, $dflt"
 AssertPolicy 'GET' '/profile' '' $dflt
 AssertPolicy 'GET' '/chat' '' $dflt
 AssertPolicy 'GET' '/chat' 'origin' "origin, $dflt"
 'PASS: production Nginx config syntax + exact route reference policy; other requests kept their existing header.'
}finally{
 if($id -match '^[a-f0-9]{64}$'){docker stop $id | Out-Null}
 if(Test-Path -LiteralPath $temp){
  $entry=Get-Item -LiteralPath $temp -Force
  if($entry.Parent.FullName -ine $base -or $entry.Name -cne $tag -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Unexpected cleanup path'}
  Remove-Item -LiteralPath $entry.FullName -Recurse -Force
 }
}

