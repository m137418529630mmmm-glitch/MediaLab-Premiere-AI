$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Root = Split-Path -Parent $PSScriptRoot
$RuntimeDir = Join-Path $Root "runtime"
$TmpDir = Join-Path $Root ".tmp-downloads"

New-Item -ItemType Directory -Force -Path $RuntimeDir, $TmpDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $RuntimeDir "ffmpeg") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $RuntimeDir "node") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $RuntimeDir "cloudflared") | Out-Null

function Download-WithRetry($Url, $OutFile) {
  for ($i = 1; $i -le 3; $i++) {
    try {
      Write-Host "  Downloading ($i/3): $Url"
      Invoke-WebRequest -Uri $Url -OutFile $OutFile -UseBasicParsing
      return
    } catch {
      Write-Warning "  Download attempt $i failed: $_"
      if ($i -eq 3) { throw }
      Start-Sleep -Seconds 5
    }
  }
}

Write-Host "=== [1/4] Downloading Portable FFmpeg (Windows x64 Essentials) ==="
$ffmpegExe = Join-Path $RuntimeDir "ffmpeg\ffmpeg.exe"
if (-not (Test-Path $ffmpegExe)) {
  $ffZip = Join-Path $TmpDir "ffmpeg.zip"
  $ffExtract = Join-Path $TmpDir "ffmpeg_extract"
  Download-WithRetry "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip" $ffZip
  if (Test-Path $ffExtract) { Remove-Item -Recurse -Force $ffExtract }
  Expand-Archive -Path $ffZip -DestinationPath $ffExtract -Force
  $binFolder = Get-ChildItem -Path $ffExtract -Directory | Select-Object -First 1
  Copy-Item -Path (Join-Path $binFolder.FullName "bin\ffmpeg.exe") -Destination (Join-Path $RuntimeDir "ffmpeg\ffmpeg.exe") -Force
  Copy-Item -Path (Join-Path $binFolder.FullName "bin\ffprobe.exe") -Destination (Join-Path $RuntimeDir "ffmpeg\ffprobe.exe") -Force
  Write-Host "  [OK] FFmpeg bundled."
} else {
  Write-Host "  [OK] FFmpeg already present."
}

Write-Host "=== [2/4] Downloading Portable Node.js LTS (Windows x64) ==="
$nodeExe = Join-Path $RuntimeDir "node\node.exe"
if (-not (Test-Path $nodeExe)) {
  $nodeVer = "v20.18.1"
  $nodeZip = Join-Path $TmpDir "node.zip"
  $nodeExtract = Join-Path $TmpDir "node_extract"
  Download-WithRetry "https://nodejs.org/dist/$nodeVer/node-$nodeVer-win-x64.zip" $nodeZip
  if (Test-Path $nodeExtract) { Remove-Item -Recurse -Force $nodeExtract }
  Expand-Archive -Path $nodeZip -DestinationPath $nodeExtract -Force
  $nodeFolder = Get-ChildItem -Path $nodeExtract -Directory | Select-Object -First 1
  Copy-Item -Path (Join-Path $nodeFolder.FullName "node.exe") -Destination (Join-Path $RuntimeDir "node\node.exe") -Force
  Copy-Item -Path (Join-Path $nodeFolder.FullName "npm.cmd") -Destination (Join-Path $RuntimeDir "node\npm.cmd") -Force
  Copy-Item -Path (Join-Path $nodeFolder.FullName "npx.cmd") -Destination (Join-Path $RuntimeDir "node\npx.cmd") -Force
  Copy-Item -Path (Join-Path $nodeFolder.FullName "node_modules") -Destination (Join-Path $RuntimeDir "node\node_modules") -Recurse -Force
  Write-Host "  [OK] Node.js $nodeVer bundled."
} else {
  Write-Host "  [OK] Node.js already present."
}

Write-Host "=== [3/4] Downloading Cloudflared (Windows x64) ==="
$cfExe = Join-Path $RuntimeDir "cloudflared\cloudflared.exe"
if (-not (Test-Path $cfExe)) {
  Download-WithRetry "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" $cfExe
  Write-Host "  [OK] Cloudflared bundled."
} else {
  Write-Host "  [OK] Cloudflared already present."
}

Write-Host "=== [4/4] Installing MCP Server & Whisper Tiny npm packages ==="
Push-Location (Join-Path $Root "mcp-server")
try {
  & npm install --omit=dev --no-audit --no-fund
  Write-Host "  [OK] MCP Server & Whisper Tiny packages installed."
} finally {
  Pop-Location
}

Write-Host "=== Cleaning temporary downloads ==="
if (Test-Path $TmpDir) { Remove-Item -Recurse -Force $TmpDir }
Write-Host "=== All runtimes prepared successfully! ==="
