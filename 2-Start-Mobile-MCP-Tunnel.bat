@echo off
chcp 65001 >nul
title MediaLab AI Studio - Mobile Gemini MCP Tunnel
echo ============================================================
echo   MediaLab AI Studio - Online MCP for Mobile Gemini
echo ============================================================
echo.

set "PATH=%LOCALAPPDATA%\MediaLab-AI-Studio-Runtimes\node;%LOCALAPPDATA%\MediaLab-AI-Studio-Runtimes\cloudflared;%PATH%"
set "NODE_BIN=node"
if exist "%~dp0runtime\node\node.exe" set "NODE_BIN=%~dp0runtime\node\node.exe"

set "CF_BIN=cloudflared"
if exist "%~dp0runtime\cloudflared\cloudflared.exe" set "CF_BIN=%~dp0runtime\cloudflared\cloudflared.exe"

if "%MEDIALAB_TOKEN%"=="" (
  for /f %%i in ('powershell -NoProfile -Command "[guid]::NewGuid().ToString([string][char]78)+[guid]::NewGuid().ToString([string][char]78)"') do set "MEDIALAB_TOKEN=ml_%%i"
)

echo Secret Token for this session: %MEDIALAB_TOKEN%
if not exist "%~dp0mcp-server\node_modules\@modelcontextprotocol\sdk" (
  echo [INFO] Installing MCP Server packages first...
  pushd "%~dp0mcp-server"
  call npm install --no-audit --no-fund
  popd
)
echo Starting local MCP HTTP server on port 47891...
start "MediaLab MCP HTTP" /D "%~dp0mcp-server" cmd /k ""%NODE_BIN%" server.mjs --http --port 47891"

timeout /t 2 >nul

if not exist "%CF_BIN%" (
  where cloudflared >nul 2>nul
  if errorlevel 1 (
    echo.
    echo [INFO] cloudflared is not installed yet.
    echo Install it once with: winget install Cloudflare.cloudflared
    pause
    exit /b
  )
)

echo.
echo Copy the https://....trycloudflare.com URL below and add:
echo   /mcp?token=%MEDIALAB_TOKEN%
echo Example: https://xxxx.trycloudflare.com/mcp?token=%MEDIALAB_TOKEN%
echo Paste that full URL in Google Gemini -^> Settings -^> Connected Apps (Custom MCP).
echo.
"%CF_BIN%" tunnel --url http://127.0.0.1:47891
pause
