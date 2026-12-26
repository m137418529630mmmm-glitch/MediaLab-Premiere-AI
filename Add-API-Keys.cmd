@echo off
chcp 65001 >nul
title MediaLab AI Studio - API Keys Setup (Before GitHub Upload)
set "ML_ROOT=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference = 'Stop'; " ^
  "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; " ^
  "Write-Host '====================================================================' -ForegroundColor Cyan; " ^
  "Write-Host '   MediaLab AI Studio - Interactive API Keys Setup (Pre-Build)' -ForegroundColor Cyan; " ^
  "Write-Host '   Add your keys here before pushing to GitHub. Press Enter to skip.' -ForegroundColor Gray; " ^
  "Write-Host '====================================================================' -ForegroundColor Cyan; " ^
  "Write-Host ''; " ^
  "function Ask-Keys([string]$title, [bool]$multi) { " ^
  "  $list = @(); $n = 1; " ^
  "  Write-Host ('--- ' + $title + ' ---') -ForegroundColor Yellow; " ^
  "  while ($true) { " ^
  "    if ($n -eq 1) { $prompt = 'Enter ' + $title + ' Key #' + $n + ' (or press Enter to skip)' } " ^
  "    else { $prompt = 'Add another ' + $title + ' Key #' + $n + '? (press Enter to move to next)' } " ^
  "    $val = Read-Host $prompt; " ^
  "    if ([string]::IsNullOrWhiteSpace($val)) { break } " ^
  "    $list += $val.Trim(); " ^
  "    Write-Host ('  [OK] Added ' + $title + ' Key #' + $n) -ForegroundColor Green; " ^
  "    if (-not $multi) { break } " ^
  "    $n++; " ^
  "  } " ^
  "  Write-Host ''; " ^
  "  return ($list -join ','); " ^
  "} " ^
  "function ToB64([string]$s) { " ^
  "  if ([string]::IsNullOrWhiteSpace($s)) { return '' } " ^
  "  return [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s.Trim())); " ^
  "} " ^
  "$gemini   = Ask-Keys 'Google Gemini API' $true; " ^
  "$groq     = Ask-Keys 'Groq API (Whisper SRT + AI)' $true; " ^
  "$pixabay  = Ask-Keys 'Pixabay API (Stock Media)' $false; " ^
  "$pexels   = Ask-Keys 'Pexels API (Stock Media)' $false; " ^
  "$giphy    = Ask-Keys 'GIPHY API (GIFs)' $false; " ^
  "$freesnd  = Ask-Keys 'Freesound API (SFX)' $false; " ^
  "$obj = [ordered]@{ " ^
  "  _gk = (ToB64 $gemini); " ^
  "  _gq = (ToB64 $groq); " ^
  "  _px = (ToB64 $pixabay); " ^
  "  _pe = (ToB64 $pexels); " ^
  "  _gp = (ToB64 $giphy); " ^
  "  _fs = (ToB64 $freesnd); " ^
  "  keyGemini = ''; keyGroq = ''; keyPexels = ''; keyPixabay = ''; keyGiphy = ''; keyFreesound = '' " ^
  "}; " ^
  "$outPath = Join-Path $env:ML_ROOT 'extension\client\api-config.js'; " ^
  "$js = 'window.MEDIALAB_DEFAULT_KEYS = ' + ($obj | ConvertTo-Json -Depth 5) + ';'; " ^
  "[System.IO.File]::WriteAllText($outPath, $js, (New-Object System.Text.UTF8Encoding($false))); " ^
  "Write-Host '====================================================================' -ForegroundColor Green; " ^
  "Write-Host ('[SUCCESS] Keys encoded & saved into: ' + $outPath) -ForegroundColor Green; " ^
  "Write-Host ('  Gemini keys   : ' + $(if($gemini){($gemini -split ',').Count}else{0})) -ForegroundColor White; " ^
  "Write-Host ('  Groq keys     : ' + $(if($groq){($groq -split ',').Count}else{0})) -ForegroundColor White; " ^
  "Write-Host ('  Pixabay key   : ' + $(if($pixabay){'Added'}else{'Skipped'})) -ForegroundColor White; " ^
  "Write-Host ('  Pexels key    : ' + $(if($pexels){'Added'}else{'Skipped'})) -ForegroundColor White; " ^
  "Write-Host ('  GIPHY key     : ' + $(if($giphy){'Added'}else{'Skipped'})) -ForegroundColor White; " ^
  "Write-Host ('  Freesound key : ' + $(if($freesnd){'Added'}else{'Skipped'})) -ForegroundColor White; " ^
  "Write-Host 'Now push this folder to GitHub to build the .exe automatically!' -ForegroundColor Cyan; " ^
  "Write-Host '====================================================================' -ForegroundColor Green;"
echo.
pause
