@echo off
powershell.exe -NoProfile -File "%~dp0scripts\docker-live.ps1" %*
if errorlevel 1 pause
