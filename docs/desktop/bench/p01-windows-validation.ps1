# Requires Windows PowerShell 5.1, Python 3 and an interactive user session.
# Tests the pinned P01 artifact, not newer source; does not build or use the network.
param([Parameter(Mandatory=$true)][string]$Installer)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$artifact=(Get-Item -LiteralPath $Installer)
if ($artifact.Length -ne 2733199 -or (Get-FileHash -LiteralPath $artifact.FullName).Hash -ne '8FA6EAC52FA5439967F5F9E509713863620627FE9AECA0F71A81F6AC4F11CC8F') { throw 'Not the audited P01 artifact.' }
function HasInstall {
    $keys='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
    return [bool]@(Get-ItemProperty $keys -EA SilentlyContinue | Where-Object { $_.DisplayName -like '*Genyxo*' }).Count
}
if ((HasInstall) -or (Get-Process -Name 'genyxo-desktop' -EA SilentlyContinue) -or (Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA 'Genyxo Desktop\genyxo-desktop.exe'))) {throw 'Existing Genyxo installation or process, not testing.'}
$dir=Join-Path ([IO.Path]::GetTempPath()) ('genyxo-p01-validation-'+[Guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $dir
$un=Join-Path $dir 'uninstall.exe'
$exe=Join-Path $dir 'genyxo-desktop.exe'
$db=Join-Path $env:LOCALAPPDATA 'com.genyxo.desktop\shell-v1.sqlite3'
$python=(Get-Command python -CommandType Application|Select-Object -First 1).Source
function ReadRow {
    if (!(Test-Path -LiteralPath $db)) {return ''}
    $row=& $python -c "import pathlib,sqlite3,sys; d=sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True); r=d.execute('SELECT x,y,w,h FROM shell_window WHERE id=1').fetchone(); print(','.join(map(str,r)) if r else '')" $db
    if($LASTEXITCODE -ne 0){throw 'Cannot read geometry row.'}; return [string]$row
}
$prior=ReadRow
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class P01 {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L,T,R,B; }
  [DllImport("user32")] public static extern bool GetWindowRect(IntPtr h,out Rect r);
  [DllImport("user32")] public static extern bool GetClientRect(IntPtr h,out Rect r);
  [DllImport("user32")] public static extern bool SetWindowPos(IntPtr h,IntPtr z,int x,int y,int w,int h2,uint f);
  [DllImport("user32")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32")] public static extern IntPtr GetMenu(IntPtr h);
  [DllImport("user32")] public static extern IntPtr GetSubMenu(IntPtr h,int p);
  [DllImport("user32")] public static extern int GetMenuItemCount(IntPtr h);
  [DllImport("user32",CharSet=CharSet.Unicode)] public static extern int GetMenuString(IntPtr h,uint i,StringBuilder s,int n,uint f);
  [DllImport("user32")] public static extern uint GetMenuItemID(IntPtr h,int p);
  [DllImport("user32")] public static extern bool PostMessage(IntPtr h,uint msg,IntPtr w,IntPtr l);
  public static uint FindMenu(IntPtr m,string name) {
    for (int i=0;i<GetMenuItemCount(m);i++) {
      var s=new StringBuilder(200);GetMenuString(m,(uint)i,s,200,0x400);
      var sub=GetSubMenu(m,i);
      if(sub!=IntPtr.Zero){uint rec=FindMenu(sub,name); if(rec!=0)return rec;}
      else if(s.ToString().Replace("&","").Split('\t')[0]==name)return GetMenuItemID(m,i);
    }
    return 0;
  }
}
'@
$null=[P01]::SetThreadDpiAwarenessContext([IntPtr](-4))
function RectInfo([IntPtr]$h){
  $o=New-Object P01+Rect; $c=New-Object P01+Rect
  if(![P01]::GetWindowRect($h,[ref]$o) -or ![P01]::GetClientRect($h,[ref]$c)){throw 'Read geometry failed.'}
  return [PSCustomObject]@{x=$o.L;y=$o.T;ow=$o.R-$o.L;oh=$o.B-$o.T;row=(@($o.L,$o.T,$c.R,$c.B) -join ',')}
}
function Position([IntPtr]$h,$x,$y,$w,$height) {
  if(![P01]::SetWindowPos($h,[IntPtr]::Zero,$x,$y,$w,$height,0x0014)){throw 'Position rejected.'}
  Start-Sleep -Milliseconds 250
}
function Element([IntPtr]$h,[string]$name){
  $root=[Windows.Automation.AutomationElement]::FromHandle($h)
  $cond=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty,$name)
  return $root.FindFirst([Windows.Automation.TreeScope]::Descendants,$cond)
}
function WaitElement([IntPtr]$h,[string]$name){
  $limit=[Diagnostics.Stopwatch]::StartNew()
  while($limit.Elapsed.TotalSeconds -lt 12) {
    $el=Element $h $name
    if($el){return $el}; Start-Sleep -Milliseconds 130
  }
  throw "Renderer element missing: $name"
}
function Dispatch([IntPtr]$h,[string]$name) {
  $m=[P01]::FindMenu([P01]::GetMenu($h),$name)
  if(!$m -or ![P01]::PostMessage($h,0x111,[IntPtr]([long]$m),[IntPtr]::Zero)){throw "Menu command missing: $name"}
}
function Launch {
  $script:clock=[Diagnostics.Stopwatch]::StartNew(); $script:app=Start-Process -FilePath $exe -WorkingDirectory $dir -PassThru
  while($clock.Elapsed.TotalSeconds -lt 20){$app.Refresh(); if($app.HasExited){throw 'App exited'};if($app.MainWindowHandle -ne [IntPtr]::Zero -and $app.MainWindowTitle -ceq 'Genyxo Desktop'){return $app.MainWindowHandle};Start-Sleep -Milliseconds 50}
  throw 'No Genyxo window.'
}
function CloseApp {if(!$app.CloseMainWindow() -or !$app.WaitForExit(12000)){throw 'Graceful close failed.'}}
function MemorySample($rootId){
  $tree=@([int]$rootId);$all=@(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId)
  do { $n=$tree.Count; $tree+=@($all|Where-Object { [int]$_.ParentProcessId -in $tree -and [int]$_.ProcessId -notin $tree } |ForEach-Object {[int]$_.ProcessId}) } while($tree.Count -gt $n)
  $procs=@(Get-Process -Id $tree -EA SilentlyContinue)
  $private=($procs|Measure-Object -Property PrivateMemorySize64 -Sum).Sum
  $ws=($procs|Measure-Object -Property WorkingSet64 -Sum).Sum
  return 'processes={0} privateBytes={1} workingSetSumBytes={2}' -f $procs.Count,$private,$ws
}
$changed=$false; $orig=$null; $app=$null
try {
 $ins=Start-Process -FilePath $artifact.FullName -ArgumentList @('/S',"/D=$dir") -WindowStyle Hidden -PassThru
 if(!$ins.WaitForExit(150000) -or $ins.ExitCode -ne 0 -or !(Test-Path -LiteralPath $exe) -or !(Test-Path -LiteralPath $un)){throw 'Installer failed.'}
 $h=Launch
 $version=WaitElement $h 'Genyxo Desktop 0.1.0'
 $button=WaitElement $h 'Настройки приложения'
 Write-Output "READY_MS=$($clock.ElapsedMilliseconds) (stopwatch includes UIA polling)"
 $button.SetFocus()
 Start-Sleep -Milliseconds 250
 Write-Output "SETTINGS_BUTTON_FOCUS=$($button.Current.HasKeyboardFocus)"
 Dispatch $h 'Настройки…'
 foreach($name in @('0.1.0','Предварительный','Windows','Локальная SQLite','Ctrl+,')){ $null=WaitElement $h $name }
 Write-Output 'NATIVE_MENU_SETTINGS_AND_DTO=PASS'
 Dispatch $h 'Назад'; $null=WaitElement $h 'Рабочее пространство'
 Dispatch $h 'Вперёд'; $null=WaitElement $h 'Локальная SQLite'
 $homeButton=WaitElement $h 'На главную'
 $homeButton.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
 $null=WaitElement $h 'Настройки приложения'
 Write-Output 'NATIVE_MENU_HISTORY_AND_RENDERER_HOME=PASS'
 # Dispatch only to this HWND. Each observation includes native->renderer and UIA overhead.
 $times=@()
 foreach($n in 0..29){
   if(($n%2) -eq 0){$command='Настройки…';$landmark='Локальная SQLite'}
   else{$command='Назад';$landmark='Настройки приложения'}
   $tick=[Diagnostics.Stopwatch]::StartNew();Dispatch $h $command
   while(!(Element $h $landmark)){
      if($tick.Elapsed.TotalSeconds -gt 5){throw "Timed out: $command"};Start-Sleep -Milliseconds 5
   }
   $times+=$tick.Elapsed.TotalMilliseconds
 }
 $sorted=@($times|Sort-Object);$median=($sorted[14]+$sorted[15])/2
 Write-Output ('MENU_SAMPLES={0} MEDIAN_MS={1:F1} P95_MS={2:F1} MAX_MS={3:F1}' -f $times.Count,$median,$sorted[[math]::Ceiling(0.95*$times.Count)-1],$sorted[-1])
 $orig=RectInfo $h
 if($prior -and $orig.row -ceq $prior -and $orig.ow -ge 650 -and $orig.oh -ge 500){
   $changed=$true
   Position $h ($orig.x+7) ($orig.y+8) ($orig.ow-26) ($orig.oh-28)
   $target=(RectInfo $h).row
   if($target -ceq $prior){throw 'Window did not change'}
 } else {Write-Output 'SKIP_GEOMETRY_MUTATION=no original normal row matched or window too small'}
 Start-Sleep -Seconds 60
 Write-Output ('IDLE_60S ' + (MemorySample $app.Id))
 CloseApp
 $saved=ReadRow
 if($changed -and $saved -cne $target){throw 'SQLite row mismatch'}
 $h=Launch; $null=WaitElement $h 'Genyxo Desktop 0.1.0'
 Write-Output "RELAUNCH_READY_MS=$($clock.ElapsedMilliseconds)"
 if($changed){
   if((RectInfo $h).row -cne $target){throw 'Restore mismatch'}
   Position $h $orig.x $orig.y $orig.ow $orig.oh
   if((RectInfo $h).row -cne $prior){throw 'Original geometry not restored'}
   Write-Output 'SQLITE_CHANGED_ROW_AND_RELAUNCH_RECT=PASS'
 }
 CloseApp
 if($changed -and (ReadRow) -cne $prior){throw 'Original stored geometry mismatch'}; $changed=$false
}finally{
  try {
    if($changed -and (!$app -or $app.HasExited)){ $h=Launch }
    if($app -and !$app.HasExited){
       $app.Refresh()
       if($changed -and $orig -and $app.MainWindowHandle -ne [IntPtr]::Zero){Position $app.MainWindowHandle $orig.x $orig.y $orig.ow $orig.oh}
       if(!$app.CloseMainWindow() -or !$app.WaitForExit(10000)){$app.Kill();$app.WaitForExit()}
    }
  } finally {
    if(Test-Path -LiteralPath $un){$ui=Start-Process -FilePath $un -ArgumentList '/S' -WindowStyle Hidden -PassThru;if(!$ui.WaitForExit(90000)){throw 'Uninstaller timeout'}
      $stop=[Diagnostics.Stopwatch]::StartNew();while(((Test-Path -LiteralPath $exe) -or (HasInstall)) -and $stop.Elapsed.TotalSeconds -lt 20){Start-Sleep -Milliseconds 200}
      if($ui.ExitCode -ne 0 -or (Test-Path -LiteralPath $exe) -or (HasInstall)){throw 'Uninstaller cleanup incomplete.'}
      Write-Output "UNINSTALLED=PASS PRIOR_ROW_UNCHANGED=$((ReadRow) -ceq $prior)"
    }
  }
}
