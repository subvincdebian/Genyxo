# Passive Windows UI Automation observer. Does not launch or activate a window,
# send input, capture a token, or open a debugger. Start it on a fresh lab chat.
param(
  [Parameter(Mandatory=$true)][ValidateRange(1,2147483647)][int]$DesktopPid,
  [ValidateRange(10,120)][int]$WaitSeconds = 45
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$process = Get-Process -Id $DesktopPid
if ($process.ProcessName -ne 'genyxo-desktop' -or $process.MainWindowHandle -eq [IntPtr]::Zero) {
  throw 'Expected the already-open Genyxo Desktop process and its main window.'
}
$window = [System.Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
if ($window.Current.ProcessId -ne $DesktopPid) {
  throw 'The window is not owned by the selected running process.'
}
$first = 'Проверка потока Genyxo 🧪'
$joined = $first + '. Локальная фикстура.'
$completed = @('Тестовый ответ получен.', 'Test response complete.')
$tree = [System.Windows.Automation.TreeScope]::Descendants

function Test-VisibleExact([string]$Name) {
  if ($process.HasExited) { throw 'The selected desktop process closed.' }
  $nameCondition = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::NameProperty, $Name
  )
  $visibleCondition = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::IsOffscreenProperty, $false
  )
  $condition = [System.Windows.Automation.AndCondition]::new($nameCondition, $visibleCondition)
  $matches = $window.FindAll($tree, $condition)
  foreach ($element in $matches) {
    try {
      $rect = $element.Current.BoundingRectangle
      if ($rect.Width -gt 0 -and $rect.Height -gt 0) { return $true }
    } catch [System.Windows.Automation.ElementNotAvailableException] {
      # React can replace a text node during streaming. Check the next sample.
    }
  }
  return $false
}

function Test-TerminalVisible {
  foreach ($label in $completed) { if (Test-VisibleExact $label) { return $true } }
  return $false
}

if ((Test-VisibleExact $first) -or (Test-VisibleExact $joined) -or (Test-TerminalVisible)) {
  throw 'Use a fresh lab chat. The fixture response or its terminal status is already visible.'
}
Write-Host 'Waiting for one submitted lab message in the selected app. This observer sends no input.'
$clock = [System.Diagnostics.Stopwatch]::StartNew()
$observedPartial = $false
while ($clock.Elapsed.TotalSeconds -lt $WaitSeconds) {
  $partial = Test-VisibleExact $first
  $isFinal = Test-VisibleExact $joined
  $isTerminal = Test-TerminalVisible
  if (!$observedPartial -and ($isFinal -or $isTerminal)) {
    throw 'The final result became visible before a distinct visible partial response was observed.'
  }
  if ($partial -and !$isFinal -and !$isTerminal -and !$observedPartial) {
    $observedPartial = $true
    Write-Host 'PASS: the installed-window accessibility tree exposes a visible first token before completion.'
  }
  if ($observedPartial -and $isFinal -and $isTerminal) {
    Write-Host 'PASS: the complete fixture answer and terminal status are visible afterwards.'
    exit 0
  }
  Start-Sleep -Milliseconds 60
}
throw 'No complete observation. Confirm lab sign-in, one submission, sidecar delay, and WebView accessibility; do not count this as a pass.'
