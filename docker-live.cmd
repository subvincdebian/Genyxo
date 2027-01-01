@echo off
setlocal
powershell.exe -NoProfile -File "%~dp0scripts\docker-live.ps1" %*
set "result=%errorlevel%"
if not "%result%"=="0" pause
exit /b %result%
