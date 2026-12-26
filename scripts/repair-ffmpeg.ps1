$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$root = Split-Path -Parent $PSScriptRoot
$private = Join-Path $env:LOCALAPPDATA 'MediaLab-AI-Studio-Runtimes\ffmpeg'
$profileDir = Join-Path $env:APPDATA 'MediaLab-Premiere-AI'
$manifest = Join-Path $profileDir 'runtime-paths.json'
$paths = [PSCustomObject]@{}
if (Test-Path -LiteralPath $manifest) {
  try { $paths = Get-Content -Raw -LiteralPath $manifest -Encoding UTF8 | ConvertFrom-Json } catch {}
}
if (!$paths) { $paths = [PSCustomObject]@{} }
function Test-MediaLabEncoder([string]$file) {
  if (!$file -or !(Test-Path -LiteralPath $file -PathType Leaf)) { return $false }
  try {
    if ([IO.Path]::GetFileName($file) -ne 'ffmpeg.exe'){return $false}
    $enc = (& $file -hide_banner -encoders | Out-String)
    if ($LASTEXITCODE -ne 0 -or $enc -notmatch 'prores_ks' -or $enc -notmatch 'libx264'){return $false}
    $filters=(& $file -hide_banner -filters | Out-String)
    return ($LASTEXITCODE -eq 0 -and $filters -match '\sloop\s' -and $filters -match 'silencedetect')
  } catch { return $false }
}
$choices = @(
  $paths.ffmpeg,
  (Join-Path $private 'ffmpeg.exe'),
  (Join-Path $root 'runtime\ffmpeg\ffmpeg.exe'),
  (Join-Path $root 'runtime\ffmpeg\bin\ffmpeg.exe'),
  (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\ffmpeg.exe'),
  'C:\ffmpeg\bin\ffmpeg.exe',
  (Join-Path $env:ProgramFiles 'ffmpeg\bin\ffmpeg.exe')
)
$choices += @(Get-Command ffmpeg.exe -All -CommandType Application -ErrorAction SilentlyContinue | ForEach-Object { $_.Source })
$selected = $null
foreach ($file in $choices) {
  if (Test-MediaLabEncoder $file) { $selected = $file; break }
}
if (!$selected) {
  $tempDir = Join-Path ([IO.Path]::GetTempPath()) ('MediaLab-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
  try {
    $zip = Join-Path $tempDir 'ffmpeg.zip'
    $url = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
    for ($attempt = 1; $attempt -le 3; $attempt++) {
      try {
        Write-Host "Downloading FFmpeg essentials ($attempt/3)..."
        Invoke-WebRequest -UseBasicParsing -Uri "$url.sha256" -TimeoutSec 30 -OutFile "$zip.sha256"
        $sha=Get-Content -Raw -LiteralPath "$zip.sha256"
        if ($sha -notmatch '(?i)\b[0-9a-f]{64}\b'){throw 'FFmpeg checksum unavailable. Install Gyan.FFmpeg with winget and retry.'}
        $expected=$Matches[0]
        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zip -TimeoutSec 240
        if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $expected){throw 'FFmpeg checksum mismatch'}
        break
      } catch {
        if ($attempt -eq 3) { throw }
        Start-Sleep -Seconds 3
      }
    }
    Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $tempDir 'unpacked') -Force
    $binary = Get-ChildItem -LiteralPath $tempDir -Recurse -File -Filter ffmpeg.exe | Select-Object -First 1
    if (!(Test-MediaLabEncoder $binary.FullName)) { throw 'Missing or incompatible FFmpeg build.' }
    New-Item -ItemType Directory -Path $private -Force | Out-Null
    $selected = Join-Path $private 'ffmpeg.exe'
    Copy-Item -LiteralPath $binary.FullName -Destination $selected -Force
    $oldFfprobe = Join-Path $private 'ffprobe.exe'; if (Test-Path -LiteralPath $oldFfprobe) { Remove-Item -LiteralPath $oldFfprobe -Force -ErrorAction SilentlyContinue }
  } finally {
    Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
if (!(Test-MediaLabEncoder $selected)) { throw 'FFmpeg check failed. Set the full path to ffmpeg.exe in panel settings.' }
New-Item -ItemType Directory -Path $profileDir -Force | Out-Null
$paths | Add-Member -Force -NotePropertyName ffmpeg -NotePropertyValue $selected
foreach ($name in 'node','cloudflared') {
  $tool = Get-Command "$name.exe" -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($tool) { $paths | Add-Member -Force -NotePropertyName $name -NotePropertyValue $tool.Source }
}
[IO.File]::WriteAllText($manifest, ($paths | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
Write-Host "[OK] FFmpeg - ProRes and H.264 ready: $selected"
