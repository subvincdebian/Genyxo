param(
  [Parameter(Mandatory=$true)][string]$Installer,
  [Parameter(Mandatory=$true)][string]$Sha256,
  [switch]$NativeMenu
)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if((Get-FileHash -LiteralPath $Installer).Hash -ne $Sha256){throw 'Different P02 artifact'}
$reg=@('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')
function Get-GenyxoInstall {
  Get-ItemProperty $reg -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*Genyxo*' }
}
if(@(Get-GenyxoInstall).Count -or (Get-Process -Name genyxo-desktop -ErrorAction SilentlyContinue)){throw 'An existing Genyxo app or process must not be overwritten'}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class P02Window {
  [DllImport("user32")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32")] public static extern IntPtr GetMenu(IntPtr h);
  [DllImport("user32")] public static extern IntPtr GetSubMenu(IntPtr h, int p);
  [DllImport("user32")] public static extern int GetMenuItemCount(IntPtr h);
  [DllImport("user32", CharSet=CharSet.Unicode)] public static extern int GetMenuString(IntPtr h, uint i, StringBuilder s, int n, uint f);
  [DllImport("user32")] public static extern uint GetMenuItemID(IntPtr h, int p);
  [DllImport("user32")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  public static uint FindMenu(IntPtr menu, string name) {
    for (int i = 0; i < GetMenuItemCount(menu); i++) {
      var s = new StringBuilder(200);
      GetMenuString(menu, (uint)i, s, 200, 0x400);
      var sub = GetSubMenu(menu, i);
      if (sub != IntPtr.Zero) {
        uint nested = FindMenu(sub, name);
        if (nested != 0) return nested;
      } else if (s.ToString().Replace("&", "").Split('\t')[0] == name) {
        return GetMenuItemID(menu, i);
      }
    }
    return 0;
  }
}
"@
function Find-Named([IntPtr]$handle,[string[]]$names,[switch]$Button) {
  $root=[Windows.Automation.AutomationElement]::FromHandle($handle)
  foreach($name in $names) {
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$name)
    foreach($item in $root.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){
      if (!$Button -or $item.Current.ControlType -eq [Windows.Automation.ControlType]::Button){return $item}
    }
  }
}
function Wait-Named([IntPtr]$handle,[string[]]$names,[switch]$Button,[switch]$Absent) {
  $watch=[Diagnostics.Stopwatch]::StartNew()
  do {
    $item=Find-Named $handle $names -Button:$Button
    if($Absent -and !$item){return}
    if(!$Absent -and $item){return $item}
    Start-Sleep -Milliseconds 100
  } while($watch.Elapsed.TotalSeconds -lt 12)
  if($Absent){throw ('Native element did not close: '+($names -join '|'))}
  throw ('Native element missing: '+($names -join '|'))
}
function Invoke-UIA($element) {$element.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()}
$temp=(Get-Item -LiteralPath $env:TEMP -Force).FullName
$tag='genyxo-p02-ui-'+[Guid]::NewGuid().ToString('N')
$dir=Join-Path $temp $tag
if(Test-Path -LiteralPath $dir){throw 'Temporary install path already exists'}
[void][IO.Directory]::CreateDirectory($dir)
$exe=Join-Path $dir 'genyxo-desktop.exe'; $un=Join-Path $dir 'uninstall.exe'; $app=$null
$search=@('Поиск во всех настройках','Search all settings')
try {
  $p=Start-Process -FilePath $Installer -ArgumentList @('/S',"/D=$dir") -WindowStyle Hidden -PassThru
  if(!$p.WaitForExit(150000) -or $p.ExitCode -ne 0 -or !(Test-Path -LiteralPath $exe)){throw 'P02 test installation failed'}
  $app=Start-Process -FilePath $exe -WorkingDirectory $dir -Environment @{WEBVIEW2_USER_DATA_FOLDER=(Join-Path $dir 'qa-webview')} -PassThru
  $clock=[Diagnostics.Stopwatch]::StartNew()
  do { $app.Refresh(); if($app.HasExited){throw 'P02 exited before showing its window'}; Start-Sleep -Milliseconds 80 } until (($app.MainWindowHandle -ne 0 -and $app.MainWindowTitle -ceq 'Genyxo Desktop') -or $clock.Elapsed.TotalSeconds -gt 20)
  $h=$app.MainWindowHandle; $owner=[uint32]0
  if($h -eq 0 -or $app.MainWindowTitle -cne 'Genyxo Desktop'){throw 'No titled P02 window'}
  $null=[P02Window]::GetWindowThreadProcessId($h,[ref]$owner)
  if($owner -ne $app.Id){throw 'Unexpected window owner'}
  $null=Wait-Named $h -Names @('Code') -Button
  $null=Wait-Named $h -Names @('Genyxo') -Button
  $null=Wait-Named $h @('Project or folder','Проект или папка')
  # Inspect actual accessible names, not the input placeholder text.
  $null=Wait-Named $h $search -Absent
  Invoke-UIA (Wait-Named $h @('Настройки','Settings') -Button)
  $null=Wait-Named $h $search
  $null=Wait-Named $h @('0.1.0')
  Invoke-UIA (Wait-Named $h @('Закрыть','Close') -Button)
  $null=Wait-Named $h $search -Absent
  'PASS: installed WebView2 displayed both modes and settings via UI Automation; actual version DTO visible.'
  if($NativeMenu) {
    if([P02Window]::GetForegroundWindow() -ne $h){throw 'Native menu not tested: app does not own the foreground (no input sent)'}
    $id=[P02Window]::FindMenu([P02Window]::GetMenu($h),'Настройки…')
    if(!$id -or ![P02Window]::PostMessage($h,0x111,[IntPtr]([long]$id),[IntPtr]::Zero)){throw 'Native Settings menu dispatch failed'}
    $null=Wait-Named $h $search
    $null=Wait-Named $h @('0.1.0')
    'PASS: native Settings menu opened the same dialog in the verified app window.'
  }
  if(!$app.CloseMainWindow() -or !$app.WaitForExit(15000) -or $app.ExitCode -ne 0){throw 'P02 graceful close failed'}
} finally {
  if($app -and !$app.HasExited){$app.Kill(); $null=$app.WaitForExit(10000)}
  if(Test-Path -LiteralPath $un){
    $p=Start-Process -FilePath $un -ArgumentList '/S' -WindowStyle Hidden -PassThru
    if(!$p.WaitForExit(120000) -or $p.ExitCode -ne 0){throw 'Test uninstall not confirmed'}
    # NSIS can hand off to a temporary child after the first process exits.
    $clock=[Diagnostics.Stopwatch]::StartNew()
    while(((Test-Path -LiteralPath $exe) -or @(Get-GenyxoInstall).Count) -and $clock.Elapsed.TotalSeconds -lt 15){Start-Sleep -Milliseconds 150}
    if((Test-Path -LiteralPath $exe) -or @(Get-GenyxoInstall).Count){throw 'Temporary app or uninstall key is still present'}
    'Temporary test copy uninstalled (no app EXE or registration).'
  }
  if(Test-Path -LiteralPath $dir){
    $entry=Get-Item -LiteralPath $dir -Force
    if($entry.Name -cne $tag -or $entry.Parent.FullName -ine $temp -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Unexpected temporary cleanup path'}
    Remove-Item -LiteralPath $entry.FullName -Recurse -Force
  }
}

