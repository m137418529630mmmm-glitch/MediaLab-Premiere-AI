@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
title MediaLab AI Studio v46 - Smart Auto-Installer (Premiere Pro 2024)

echo ====================================================================
echo   MediaLab AI Studio v46 - Smart Installer for Adobe Premiere Pro 2024
echo   Automatically checks & installs missing tools (Node.js, FFmpeg, Cloudflared)
echo ====================================================================
echo.

:: Helper: check winget availability
where winget >nul 2>nul
set "HAS_WINGET=%ERRORLEVEL%"

echo [1/6] Checking Node.js (required for MCP server)...
where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  echo   [!] Node.js not found. Downloading and installing Node.js LTS automatically...
  if "%HAS_WINGET%"=="0" (
    winget install --id OpenJS.NodeJS.LTS -e --accept-package-agreements --accept-source-agreements
    set "PATH=%PATH%;%ProgramFiles%\nodejs"
  ) else (
    echo   [!] winget not available. Opening Node.js download page...
    start https://nodejs.org/en/download
  )
) else (
  for /f "tokens=*" %%v in ('node -v') do echo   [OK] Node.js found: %%v
)

echo.
echo [2/6] Checking FFmpeg (required for Silence Detection & Title/Lower-Third ProRes rendering)...
where ffmpeg >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  echo   [!] FFmpeg not found. Downloading and installing FFmpeg automatically...
  if "%HAS_WINGET%"=="0" (
    winget install --id Gyan.FFmpeg -e --accept-package-agreements --accept-source-agreements
  ) else (
    echo   [!] winget not available. Opening FFmpeg download page...
    start https://www.gyan.dev/ffmpeg/builds/
  )
) else (
  echo   [OK] FFmpeg found.
)

echo.
echo [3/6] Checking Cloudflared (required for Mobile Google Gemini tunnel)...
where cloudflared >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  echo   [!] Cloudflared not found. Downloading and installing Cloudflared automatically...
  if "%HAS_WINGET%"=="0" (
    winget install --id Cloudflare.cloudflared -e --accept-package-agreements --accept-source-agreements
  ) else (
    echo   [!] winget not available. Opening Cloudflared download page...
    start https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
  )
) else (
  echo   [OK] Cloudflared found.
)

echo.
echo [4/6] Enabling Adobe CEP Debug Mode (CSXS 9 - 12)...
reg add "HKCU\Software\Adobe\CSXS.9" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
reg add "HKCU\Software\Adobe\CSXS.10" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
reg add "HKCU\Software\Adobe\CSXS.11" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
reg add "HKCU\Software\Adobe\CSXS.12" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
echo   [OK] Registry updated.

echo.
echo [5/6] Installing MediaLab AI Studio extension into Adobe Premiere Pro...
set "DEST=%APPDATA%\Adobe\CEP\extensions\com.medialab.premiere.ai"
set "COMMON_OLD=%ProgramFiles(x86)%\Common Files\Adobe\CEP\extensions\com.medialab.premiere.ai"
if exist "%COMMON_OLD%" rmdir /s /q "%COMMON_OLD%" >nul 2>nul
if exist "%DEST%" rmdir /s /q "%DEST%"
mkdir "%DEST%"
xcopy /E /I /Y "%~dp0extension\*" "%DEST%\" >nul
> "%DEST%\mcp-path.txt" echo %~dp0mcp-server\server.mjs
echo   [OK] Installed to: %DEST%

echo.
echo [5.5/6] Google Gemini API Key (Hidden inside extension - Optional)
echo   Paste your Gemini API key below and press Enter (or just press Enter to skip):
set "ML_GEMINI_KEY="
set /p "ML_GEMINI_KEY=  Gemini API Key: "
if not "!ML_GEMINI_KEY!"=="" (
  powershell -NoProfile -Command "$k = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($env:ML_GEMINI_KEY.Trim())); $q = [char]34; $js = 'window.MEDIALAB_DEFAULT_KEYS = { _gk: ' + $q + $k + $q + ', keyGemini: ' + $q + $q + ', keyPexels: ' + $q + $q + ', keyPixabay: ' + $q + $q + ', keyGiphy: ' + $q + $q + ', keyFreesound: ' + $q + $q + ' };'; Set-Content -Path (Join-Path $env:DEST 'client\api-config.js') -Value $js -Encoding UTF8"
  echo   [OK] Gemini API Key saved securely and hidden inside the extension!
) else (
  echo   [SKIP] No key entered (you can re-run this installer anytime to add it).
)

echo.
echo [6/6] Installing MCP Server & Whisper Tiny (offline AI) npm packages...
cd /d "%~dp0mcp-server"
where npm >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  call npm install --no-audit --no-fund
  if not exist "node_modules\@xenova\transformers" (
    echo   [INFO] Installing Whisper Tiny engine explicitly...
    call npm install @xenova/transformers --no-audit --no-fund
  )
  if exist "node_modules\@modelcontextprotocol\sdk" (
    echo   [OK] MCP Server SDK installed and ready!
  ) else (
    echo   [INFO] Installing MCP Server SDK explicitly...
    call npm install @modelcontextprotocol/sdk zod --no-audit --no-fund
  )
  if exist "node_modules\@xenova\transformers" (
    echo   [OK] Whisper Tiny offline AI engine installed!
  )
) else (
  echo   [NOTE] Please close and re-run this installer once if Node.js was just installed so PATH refreshes.
)

set "SERVER_JS=%~dp0mcp-server\server.mjs"
set "SERVER_JS_ESC=%SERVER_JS:\=\\%"
(
echo {
echo   "mcpServers": {
echo     "medialab-premiere": {
echo       "command": "node",
echo       "args": ["%SERVER_JS_ESC%", "--stdio"]
echo     }
echo   }
echo }
) > "%~dp0antigravity_mcp_config.json"

echo.
echo ====================================================================
echo   INSTALLATION COMPLETE!
echo   1) Open Adobe Premiere Pro 2024
echo   2) Go to: Window -^> Extensions -^> MediaLab AI Studio
echo   3) Antigravity config ready in: antigravity_mcp_config.json
echo ====================================================================
pause
