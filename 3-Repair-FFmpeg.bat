@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\repair-ffmpeg.ps1"
if errorlevel 1 (
  echo [ERROR] FFmpeg is not ready. Check the network or place ffmpeg.exe in runtime\ffmpeg and retry.
  pause
  exit /b 1
)
echo Done. Reopen the MediaLab panel.
pause
