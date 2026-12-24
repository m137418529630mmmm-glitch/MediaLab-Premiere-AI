$ErrorActionPreference='Stop'
& (Join-Path $PSScriptRoot 'repair-ffmpeg.ps1')
& (Join-Path $PSScriptRoot 'check-tools.ps1') -Install -SkipPanel
