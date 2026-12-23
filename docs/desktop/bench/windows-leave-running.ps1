[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Installer,
    [Parameter(Mandatory)][ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$Sha256,
    [Parameter(Mandatory)][ValidateSet('Preview','Lab','Workspace')][string]$Flavor,
    [ValidateRange(5,60)][int]$WindowTimeoutSeconds = 25,
    [ValidateRange(0,2147483647)][int]$SeparateLabPid = 0,
    [ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$SeparateLabExeSha256,
    [ValidatePattern('^[1-9][0-9]{0,9}:[A-Fa-f0-9]{64}$')][string[]]$VerifiedExistingApp
)
$ErrorActionPreference = 'Stop'
$artifact = Get-Item -LiteralPath $Installer
if ($artifact.PSIsContainer -or $artifact.Extension -ine '.exe' -or
    ($artifact.Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw 'Expected a regular NSIS installer'}
$name = switch ($Flavor) {
    'Lab' { 'Genyxo Desktop Lab' }
    'Workspace' { 'Genyxo Desktop Workspace' }
    default { 'Genyxo Desktop' }
}
if ($artifact.Name -notmatch ('^'+[regex]::Escape($name)+'_[0-9].*x64-setup\.exe$')) {
    throw 'Installer flavor does not match: refuse to risk installing over another application'
}
if ((Get-FileHash -LiteralPath $artifact.FullName -Algorithm SHA256).Hash -ine $Sha256) {
    throw 'The installer digest differs from the reviewed artifact'
}
$roots = @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')
if (@(Get-ItemProperty $roots -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -ieq $name }).Count) {
    throw "The $name product is already registered; no installation or overwrite performed"
}
$root = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'GenyxoDesktopQA'
if (Test-Path -LiteralPath $root) {
    $entry=Get-Item -LiteralPath $root -Force
    if (!$entry.PSIsContainer -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw 'Unexpected QA install root'}
}
$running = @(Get-Process -Name genyxo-desktop -ErrorAction SilentlyContinue)
if ($VerifiedExistingApp) {
    if ($Flavor -ne 'Workspace' -or $SeparateLabPid -or $SeparateLabExeSha256 -or $running.Count -ne $VerifiedExistingApp.Count) {
        throw 'Workspace side-by-side install requires an exact list of existing QA processes'
    }
    $seen = @{}
    foreach ($receipt in $VerifiedExistingApp) {
        $parts = $receipt.Split(':',2)
        $ownedPid = [int]$parts[0]
        if ($seen.ContainsKey($ownedPid)) {throw 'Repeated existing process receipt'}
        $known = @($running | Where-Object { $_.Id -eq $ownedPid })
        if ($known.Count -ne 1) {throw 'Unexpected existing process; no launch or install done'}
        $bin = Get-Item -LiteralPath $known[0].MainModule.FileName -Force
        $ownedDir = $bin.Directory
        if ($bin.Name -ine 'genyxo-desktop.exe' -or $ownedDir.Parent.FullName -ine $root -or
            $ownedDir.Name -notmatch '^(lab|preview)-[0-9]{8}T[0-9]{6}-[a-f0-9]{8}$' -or
            ($ownedDir.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            ($bin.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            (Get-FileHash -LiteralPath $bin.FullName -Algorithm SHA256).Hash -ine $parts[1]) {
            throw 'Existing process is not one of the verified prior QA installs; nothing was replaced'
        }
        $seen.Add($ownedPid,$true)
    }
} elseif ($SeparateLabPid -or $SeparateLabExeSha256) {
    if ($Flavor -ne 'Preview' -or !$SeparateLabPid -or !$SeparateLabExeSha256 -or
        $running.Count -ne 1 -or $running[0].Id -ne $SeparateLabPid) {
        throw 'Side-by-side installation requires exactly the previously verified lab process and a preview installer'
    }
    $lab=Get-Item -LiteralPath $running[0].MainModule.FileName -Force
    $ld=$lab.Directory
    if ($ld.Parent.FullName -ine $root -or $ld.Name -notmatch '^lab-[0-9]{8}T[0-9]{6}-[a-f0-9]{8}$' -or
        $lab.Name -ine 'genyxo-desktop.exe' -or ($ld.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        ($lab.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-FileHash -LiteralPath $lab.FullName -Algorithm SHA256).Hash -ine $SeparateLabExeSha256) {
        throw 'The running process is not the verified lab binary; no process was stopped or replaced'
    }
} elseif ($running.Count) {
    throw 'A Genyxo Desktop process already exists; no process was stopped or replaced'
}
$leaf="$($Flavor.ToLowerInvariant())-$([DateTime]::UtcNow.ToString('yyyyMMddTHHmmss'))-$([Guid]::NewGuid().ToString('N').Substring(0,8))"
$dir=[IO.Path]::GetFullPath((Join-Path $root $leaf))
if (!$dir.StartsWith(([IO.Path]::GetFullPath($root).TrimEnd('\') + '\'), [StringComparison]::OrdinalIgnoreCase) -or
    (Test-Path -LiteralPath $dir)) {throw 'Install location was not an unused child of the QA install root'}
[void][IO.Directory]::CreateDirectory($dir)
$setup=Start-Process -FilePath $artifact.FullName -ArgumentList @('/S',"/D=$dir") -WindowStyle Hidden -PassThru
try {
    if (!$setup.WaitForExit(150000) -or $setup.ExitCode -ne 0) {
        throw "Installer did not complete cleanly; inspect only its owned directory: $dir"
    }
} finally { $setup.Dispose() }
$exe=Get-Item -LiteralPath (Join-Path $dir 'genyxo-desktop.exe')
if (($exe.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $exe.DirectoryName -ine $dir) {
    throw 'The installed binary is not a regular file in the owned folder'
}
# The user asked to leave the verified app visible; do not close it here.
$app=Start-Process -FilePath $exe.FullName -WorkingDirectory $dir -PassThru
$watch=[Diagnostics.Stopwatch]::StartNew()
try {
    do {
        $app.Refresh()
        if ($app.HasExited) {throw "Installed $Flavor exited before showing its window"}
        if ($app.MainWindowHandle -ne 0 -and $app.MainWindowTitle -like 'Genyxo Desktop*') {break}
        Start-Sleep -Milliseconds 150
    } while ($watch.Elapsed.TotalSeconds -lt $WindowTimeoutSeconds)
    if ($app.MainWindowHandle -eq 0 -or $app.MainWindowTitle -notlike 'Genyxo Desktop*' -or
        $app.MainModule.FileName -ine $exe.FullName) {throw 'Owned process started, but its installed window was not verified'}
    [pscustomobject]@{
        Product=$name; InstallerSha256=$Sha256.ToUpperInvariant()
        ExeSha256=(Get-FileHash -LiteralPath $exe.FullName -Algorithm SHA256).Hash
        Path=$exe.FullName; ProcessId=$app.Id; WindowTitle=$app.MainWindowTitle
        WindowHandle=$app.MainWindowHandle.ToInt64()
        VerifiedAtUtc=[DateTime]::UtcNow.ToString('o')
    } | ConvertTo-Json -Compress
} finally { $app.Dispose() }
