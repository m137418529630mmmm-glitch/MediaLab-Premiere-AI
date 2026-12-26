@echo off
setlocal DisableDelayedExpansion
title MediaLab AI Studio 1.0.22
echo Close Premiere before updating. Keep this folder for Whisper and MCP.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\repair-ffmpeg.ps1"
if errorlevel 1 goto fail
for %%V in (9 10 11 12 13 14) do (
 reg add "HKCU\Software\Adobe\CSXS.%%V" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
 if errorlevel 1 goto fail
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install-panel.ps1"
if errorlevel 1 goto fail
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\check-tools.ps1" -Install
if errorlevel 1 goto partial
echo [OK] MediaLab 1.0.22 installed and verified. Restart Premiere Pro.
pause
exit /b 0
:partial
echo [WARNING] Panel copied. Some checks failed. Review the log above and rerun after repair.
pause
exit /b 2
:fail
echo [ERROR] Setup stopped. Check the error above. Close Premiere before retrying.
pause
exit /b 1
