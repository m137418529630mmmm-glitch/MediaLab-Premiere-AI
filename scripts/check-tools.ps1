param([switch]$Install,[switch]$SkipPanel,[switch]$SkipFfmpeg)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$base=Split-Path -Parent $PSScriptRoot
$rt=Join-Path $env:LOCALAPPDATA 'MediaLab-AI-Studio-Runtimes'
$dir=Join-Path $env:APPDATA 'MediaLab-Premiere-AI'
$json=Join-Path $dir 'runtime-paths.json'
$tools=[PSCustomObject]@{}
if(Test-Path -LiteralPath $json){
  try { $tools=Get-Content -LiteralPath $json -Raw -Encoding UTF8 | ConvertFrom-Json } catch {}
}
if(!$tools){ $tools=[PSCustomObject]@{} }
function Test-ToolBinary([string]$name,[string]$exe){
  if(!$exe -or !(Test-Path -LiteralPath $exe -PathType Leaf)){return $false}
  try {
    if($name -eq 'ffmpeg'){
      $enc=(& $exe -hide_banner -encoders | Out-String)
      if($LASTEXITCODE -ne 0 -or $enc -notmatch 'prores_ks' -or $enc -notmatch 'libx264'){return $false}
      $filters=(& $exe -hide_banner -filters | Out-String)
      return ($LASTEXITCODE -eq 0 -and $filters -match '\sloop\s' -and $filters -match 'silencedetect')
    }
    $version=(& $exe --version | Out-String).Trim()
    if($LASTEXITCODE -ne 0){return $false}
    if($name -eq 'node'){return ($version -match '^v(\d+)\.' -and [int]$Matches[1] -ge 18)}
    return $version -match 'cloudflared version'
  } catch {return $false}
}
function Find-Tool([string]$name){
  $paths=@($tools.$name,(Join-Path $rt "$name\$name.exe"),(Join-Path $base "runtime\$name\$name.exe"))
  $paths+=@(Get-Command "$name.exe" -All -CommandType Application -ErrorAction SilentlyContinue | ForEach-Object {$_.Source})
  foreach($exe in $paths){
    if($exe -and [IO.Path]::IsPathRooted($exe) -and [IO.Path]::GetFileName($exe) -eq "$name.exe" -and (Test-ToolBinary $name $exe)){return $exe}
  }
}
function Get-VerifiedFile([string]$url,[string]$file,[string]$expected){
  if($expected -notmatch '^[0-9a-f]{64}$'){throw "No SHA-256 for $url"}
  for($i=1;$i -le 3;$i++){
    try{
      Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $file -TimeoutSec 200
      if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected){throw "Checksum mismatch for $url"}
      return
    }catch{if($i -eq 3){throw};Start-Sleep -Seconds 2}
  }
}
function Install-PrivateTool([string]$name){
  $tmp=Join-Path $rt ('setup-'+[Guid]::NewGuid().ToString('N'))
  $dest=Join-Path $rt $name
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  try{
    if($name -eq 'node'){
      $url='https://nodejs.org/dist/latest-v22.x'
      Invoke-WebRequest -UseBasicParsing -Uri "$url/SHASUMS256.txt" -TimeoutSec 45 -OutFile "$tmp\sums.txt"
      $checks=Get-Content -Raw -LiteralPath "$tmp\sums.txt"
      if($checks -notmatch '(?m)^([0-9a-f]{64})\s+\*?(node-v22\.\d+\.\d+-win-x64\.zip)\s*$'){throw 'No Node Windows x64 checksum.'}
      $sum=$Matches[1];$zipName=$Matches[2]
      Get-VerifiedFile "$url/$zipName" "$tmp\node.zip" $sum
      Expand-Archive -LiteralPath "$tmp\node.zip" -DestinationPath "$tmp\unpack"
      $src=Join-Path "$tmp\unpack" ([IO.Path]::GetFileNameWithoutExtension($zipName))
    }else{
      $release=Invoke-RestMethod -Uri 'https://api.github.com/repos/cloudflare/cloudflared/releases/latest' -TimeoutSec 45
      $asset=$release.assets | Where-Object {$_.name -eq 'cloudflared-windows-amd64.exe'} | Select-Object -First 1
      if(!$asset -or $asset.browser_download_url -notlike 'https://github.com/cloudflare/cloudflared/releases/download/*'){throw 'Missing cloudflared asset'}
      $src=Join-Path $tmp 'cloudflared'
      New-Item -ItemType Directory -Path $src | Out-Null
      Get-VerifiedFile $asset.browser_download_url "$src\cloudflared.exe" ($asset.digest -replace '^sha256:','')
    }
    if(!(Test-ToolBinary $name "$src\$name.exe")){throw "Invalid $name executable"}
    if(Test-Path -LiteralPath $dest){Move-Item -LiteralPath $dest -Destination "$tmp\old"}
    try{ Move-Item -LiteralPath $src -Destination $dest }
    catch{
      if(Test-Path -LiteralPath "$tmp\old"){Move-Item -LiteralPath "$tmp\old" -Destination $dest}
      throw
    }
  }finally{
    if(Test-Path -LiteralPath "$dest\$name.exe"){Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue}
  }
}
$missing=@()
foreach($name in 'ffmpeg','node','cloudflared'){
  if($SkipFfmpeg -and $name -eq 'ffmpeg'){continue}
  $exe=Find-Tool $name
  if(!$exe -and $Install -and $name -ne 'ffmpeg'){
    try{Install-PrivateTool $name;$exe=Find-Tool $name}catch{Write-Warning $_}
  }
  if(!$exe){$missing+=$name;continue}
  $tools | Add-Member -Force -NotePropertyName $name -NotePropertyValue $exe
  $arg=if($name -eq 'ffmpeg'){'-version'}else{'--version'}
  $ver=(& $exe $arg | Select-Object -First 1)
  Write-Host "[OK] $name $ver [$exe]"
}
if($Install){
  New-Item -ItemType Directory -Path $dir -Force | Out-Null
  [IO.File]::WriteAllText($json,($tools|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
}
if($missing -notcontains 'node'){
  $node=$tools.node
  $env:Path="$(Split-Path $node);$env:Path"
  Push-Location -LiteralPath (Join-Path $base 'mcp-server')
  try{
    $npm=Join-Path (Split-Path $node) 'npm.cmd'
    $ok=$false
    if(Test-Path -LiteralPath $npm){
      & $npm --version
      $ok=$LASTEXITCODE -eq 0
    }
    if(!$ok){$missing+='npm'}
    if($Install -and $ok -and (!$SkipPanel -or !(Test-Path -LiteralPath 'node_modules\@xenova\transformers') -or !(Test-Path -LiteralPath 'node_modules\@modelcontextprotocol\sdk'))){
      if(Test-Path -LiteralPath 'package-lock.json'){& $npm ci '--omit=dev' '--no-fund' '--no-audit'}
      else{& $npm install '--omit=dev' '--no-fund' '--no-audit'}
      if($LASTEXITCODE -ne 0){$missing+='npm packages'}
    }
    foreach($package in '@modelcontextprotocol/sdk/server/mcp.js','@xenova/transformers'){
      & $node -e "import('$package').catch(e=>{console.error(e.message);process.exitCode=1})"
      if($LASTEXITCODE -ne 0){$missing+=$package}else{Write-Host "[OK] $package"}
    }
    if($Install -and !$SkipPanel){
      $cfg=@{mcpServers=@{'medialab-premiere'=@{command=$node;args=@((Join-Path $base 'mcp-server\server.mjs'),'--stdio')}}}
      [IO.File]::WriteAllText((Join-Path $base 'antigravity_mcp_config.json'),($cfg|ConvertTo-Json -Depth 6),[Text.UTF8Encoding]::new($false))
    }
  }finally{Pop-Location}
}
if(!$SkipPanel){
  $installed=Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.medialab.premiere.ai'
  $version=(Get-Content -LiteralPath (Join-Path $base 'package.json') -Raw | ConvertFrom-Json).version
  $xml=[xml](Get-Content -LiteralPath "$installed\CSXS\manifest.xml" -Raw)
  if($xml.ExtensionManifest.ExtensionList.Extension.Version -ne $version -or $xml.ExtensionManifest.ExtensionBundleVersion -ne $version){$missing+='panel version'}else{Write-Host "[OK] Panel $version"}
  foreach($file in Get-ChildItem -LiteralPath (Join-Path $base 'extension') -Recurse -File){
    $rel=$file.FullName.Substring((Join-Path $base 'extension').Length+1)
    if($rel -eq 'client\api-config.js'){continue}
    $target=Join-Path $installed $rel
    if(!(Test-Path -LiteralPath $target) -or (Get-FileHash -LiteralPath $target).Hash -ne (Get-FileHash -LiteralPath $file.FullName).Hash){$missing+=$rel}
  }
}
if($missing.Count){throw ('Not ready - '+($missing -join ', '))}
Write-Host '[OK] All requested checks passed.'
