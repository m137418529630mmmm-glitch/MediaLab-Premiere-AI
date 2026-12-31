$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$cep = Join-Path $env:APPDATA 'Adobe\CEP\extensions'
$dest = Join-Path $cep 'com.medialab.premiere.ai'
$id = [Guid]::NewGuid().ToString('N')
$stage = Join-Path $env:APPDATA "MediaLab-Premiere-AI\stage-$id"
$backup = Join-Path $env:APPDATA "MediaLab-Premiere-AI\backup-$id"
New-Item -ItemType Directory -Path $cep,$stage -Force | Out-Null
try {
  Copy-Item -Path (Join-Path ([WildcardPattern]::Escape($root)) 'extension\*') -Destination $stage -Recurse -Force
  foreach ($needed in 'CSXS\manifest.xml','client\index.html','client\app.js','client\classic.js','client\editorial.js','client\language.js','client\workspace.js','client\workspace.css','client\api-config.js','client\lib\CSInterface.js','client\styles.css','client\timing.js','client\graphics-engine.js','client\transitions-engine.js','client\fonts\type.css','host\premiere.jsx') {
    if (!(Test-Path -LiteralPath (Join-Path $stage $needed))) { throw "Missing file: $needed" }
  }
  $expected=(Get-Content -LiteralPath "$root\package.json" -Raw | ConvertFrom-Json).version
  $xml=[xml](Get-Content -LiteralPath "$stage\CSXS\manifest.xml" -Raw)
  if($xml.ExtensionManifest.ExtensionBundleId -ne 'com.medialab.premiere.ai' -or $xml.ExtensionManifest.ExtensionBundleVersion -ne $expected -or $xml.ExtensionManifest.ExtensionList.Extension.Version -ne $expected){throw 'Wrong panel or version'}
  if(Test-Path -LiteralPath "$dest\CSXS\manifest.xml"){
    $old=[xml](Get-Content -LiteralPath "$dest\CSXS\manifest.xml" -Raw)
    if([version]$old.ExtensionManifest.ExtensionList.Extension.Version -gt [version]$expected){throw 'Newer panel already installed'}
  }
  $source=Join-Path $root 'extension'
  foreach($file in Get-ChildItem -LiteralPath $source -Recurse -File){
    $copy=Join-Path $stage ($file.FullName.Substring($source.Length+1))
    if((Get-FileHash -LiteralPath $file.FullName).Hash -ne (Get-FileHash -LiteralPath $copy).Hash){throw "Copy failed: $copy"}
  }
  $config = Join-Path $dest 'client\api-config.js'
  $newConfig = Join-Path $stage 'client\api-config.js'
  if ((Test-Path -LiteralPath $config) -and (Get-Content -LiteralPath $newConfig -Raw -Encoding UTF8) -notmatch '[:]\s*"[^"]+"') {
    Copy-Item -LiteralPath $config -Destination $newConfig -Force
  }
  $exePath = Join-Path $dest 'app-exe-path.txt'
  if (Test-Path -LiteralPath $exePath) { Copy-Item -LiteralPath $exePath -Destination $stage }
  [IO.File]::WriteAllText((Join-Path $stage 'mcp-path.txt'),(Join-Path $root 'mcp-server\server.mjs'))
  if (Test-Path -LiteralPath (Join-Path $dest 'MCP')) { Copy-Item -LiteralPath (Join-Path $dest 'MCP') -Destination $stage -Recurse -Force }
  if (Test-Path -LiteralPath $dest) { Move-Item -LiteralPath $dest -Destination $backup }
  try { Move-Item -LiteralPath $stage -Destination $dest }
  catch {
    if (Test-Path -LiteralPath $backup) { Move-Item -LiteralPath $backup -Destination $dest }
    throw
  }
  if (Test-Path -LiteralPath $backup) { Write-Host "Previous panel saved in $backup" }
  Write-Host "Installed in $dest"
} finally {
  if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
}
