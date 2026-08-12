Set-StrictMode -Version Latest

function Test-CodexGraftVersion([string]$Version) { return $Version -match '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' }

function Test-CodexGraftTempPath([string]$Path) {
  $full = [IO.Path]::GetFullPath($Path).TrimEnd([IO.Path]::DirectorySeparatorChar, [IO.Path]::AltDirectorySeparatorChar)
  $temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd([IO.Path]::DirectorySeparatorChar, [IO.Path]::AltDirectorySeparatorChar)
  return $full.StartsWith($temp + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)
}

function Get-CodexGraftStateRoot([string]$TestStateRoot, [switch]$AllowTestStateRoot) {
  if ($TestStateRoot) {
    if (-not (Test-CodexGraftTempPath $TestStateRoot)) { throw 'TestStateRoot must be contained by the OS temporary directory' }
    return [IO.Path]::GetFullPath($TestStateRoot)
  }
  if ($AllowTestStateRoot) { throw 'AllowTestStateRoot requires TestStateRoot' }
  if (-not $env:LOCALAPPDATA) { throw 'LOCALAPPDATA is required for the production state root' }
  return (Join-Path $env:LOCALAPPDATA 'CodexGraft')
}

function New-CodexGraftPlan([string]$TestStateRoot, [switch]$AllowTestStateRoot) {
  [pscustomobject]@{ action='check'; stateRoot=(Get-CodexGraftStateRoot $TestStateRoot $AllowTestStateRoot); requiresCodexActivation=$true; message='requires verified PackageFile, ExpectedSha256, and stable Version' }
}

function Get-CodexGraftReleaseCheck([string]$Root, [string]$TestReleaseMetadataFile, [string]$TestReleaseChecksumFile) {
  $metadata = $null; $checksum = $null
  if ($TestReleaseMetadataFile -or $TestReleaseChecksumFile) {
    if (-not $TestReleaseMetadataFile -or -not $TestReleaseChecksumFile -or -not (Test-CodexGraftTempPath $TestReleaseMetadataFile) -or -not (Test-CodexGraftTempPath $TestReleaseChecksumFile)) { throw 'test release metadata requires paired files contained by the OS temporary directory' }
    try { $metadata = Get-Content -LiteralPath $TestReleaseMetadataFile -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop; $checksum = Get-Content -LiteralPath $TestReleaseChecksumFile -Raw -ErrorAction Stop } catch { throw 'test release metadata is unavailable or malformed' }
  } else {
    try { $metadata = Invoke-RestMethod -UseBasicParsing -Uri 'https://api.github.com/repos/iammedved/testbytest/releases/latest' -Headers @{ Accept='application/vnd.github+json'; 'User-Agent'='CodexGraft-release-check' } -TimeoutSec 15 -ErrorAction Stop } catch { throw 'release metadata is unavailable' }
  }
  if ($null -eq $metadata -or $metadata.tag_name -notmatch '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' -or $metadata.draft -ne $false -or $metadata.prerelease -ne $false -or $null -eq $metadata.assets) { throw 'release metadata is not a stable release' }
  $version = $metadata.tag_name.Substring(1); $tarballName = "iammedved-codex-graft-$version.tgz"; $checksumName = "$tarballName.sha256"
  $assets = @($metadata.assets); $tarballs = @($assets | Where-Object { $_.name -ceq $tarballName }); $checksums = @($assets | Where-Object { $_.name -ceq $checksumName })
  if ($tarballs.Count -ne 1 -or $checksums.Count -ne 1) { throw 'release metadata is missing an exact package tuple' }
  $base = "https://github.com/iammedved/testbytest/releases/download/v$version/"
  if ($tarballs[0].browser_download_url -cne ($base + $tarballName) -or $checksums[0].browser_download_url -cne ($base + $checksumName)) { throw 'release metadata has an untrusted package URL' }
  if ($null -eq $checksum) {
    try { $checksum = (Invoke-WebRequest -UseBasicParsing -Uri $checksums[0].browser_download_url -Headers @{ 'User-Agent'='CodexGraft-release-check' } -TimeoutSec 15 -ErrorAction Stop).Content } catch { throw 'release checksum is unavailable' }
  }
  $match = [regex]::Match($checksum, ('^(?<sha>[a-f0-9]{64})[ \t]+' + [regex]::Escape($tarballName) + '[ \t]*(?:\r?\n)?$'))
  if (-not $match.Success) { throw 'release checksum is malformed' }
  $state = Get-CodexGraftState $Root
  if ($null -ne $state) { Assert-CodexGraftStoredPackage $Root $state.current }
  $currentVersion = if ($null -eq $state) { $null } else { $state.current.version }
  if ($currentVersion -eq $version -and $state.current.sha256 -cne $match.Groups['sha'].Value) { throw 'release checksum drift for the installed version' }
  $updateAvailable = if ($null -eq $currentVersion) { $true } else { ([Version]$version).CompareTo([Version]$currentVersion) -gt 0 }
  return [pscustomobject]@{ action='check'; stateRoot=$Root; currentVersion=$currentVersion; availableVersion=$version; availableSha256=$match.Groups['sha'].Value; updateAvailable=$updateAvailable; requiresApply=$true; message='verified release metadata only; no package download, installation, or Codex activation was performed' }
}

function Assert-CodexGraftKeys($Value, [string[]]$Keys, [string]$Name) {
  if ($null -eq $Value) { throw "$Name is missing" }
  $actual = @($Value.psobject.Properties | ForEach-Object Name | Sort-Object)
  $expected = @($Keys | Sort-Object)
  if (($actual -join '|') -ne ($expected -join '|')) { throw "$Name has an unknown or malformed schema" }
}

function Get-CodexGraftRecord([string]$Root, $Record, [string]$Name) {
  Assert-CodexGraftKeys $Record @('version','sha256','packagePath','verifiedAtUtc') $Name
  if (-not (Test-CodexGraftVersion $Record.version) -or $Record.sha256 -notmatch '^[a-f0-9]{64}$' -or $Record.verifiedAtUtc -notmatch '^\d{4}-\d{2}-\d{2}T.*Z$') { throw "$Name has invalid fields" }
  $expected = "packages/$($Record.version)/package.tgz"
  if ($Record.packagePath -ne $expected) { throw "$Name packagePath is not canonical" }
  $file = Join-Path $Root ($Record.packagePath -replace '/', [IO.Path]::DirectorySeparatorChar)
  $rootFull = [IO.Path]::GetFullPath($Root).TrimEnd('\') + '\'
  $fileFull = [IO.Path]::GetFullPath($file)
  if (-not $fileFull.StartsWith($rootFull, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $fileFull -PathType Leaf)) { throw "$Name package is unavailable" }
  return $Record
}

function Get-CodexGraftState([string]$Root) {
  $file = Join-Path $Root 'state.json'
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $null }
  try { $state = Get-Content -LiteralPath $file -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop } catch { throw 'state is malformed' }
  Assert-CodexGraftKeys $state @('schemaVersion','current','previous') 'state'
  if ($state.schemaVersion -ne 1) { throw 'state schemaVersion is unsupported' }
  $null = Get-CodexGraftRecord $Root $state.current 'current'
  if ($null -ne $state.previous) { $null = Get-CodexGraftRecord $Root $state.previous 'previous' }
  return $state
}

function Write-CodexGraftState([string]$Root, $State) {
  $file = Join-Path $Root 'state.json'; $temp = Join-Path $Root ('.state.' + [guid]::NewGuid().ToString('N') + '.tmp')
  $json = $State | ConvertTo-Json -Depth 5 -Compress
  try {
    [IO.File]::WriteAllText($temp, $json, (New-Object Text.UTF8Encoding($false)))
    $null = Get-Content -LiteralPath $temp -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
    if (Test-Path -LiteralPath $file) { [IO.File]::Replace($temp, $file, $null) } else { [IO.File]::Move($temp, $file) }
  } finally { if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue } }
}

function Get-CodexGraftTar() { $tar = Get-Command tar.exe -CommandType Application -ErrorAction Stop; return $tar.Source }
function Get-CodexGraftSha256([string]$Path) { $hash=[Security.Cryptography.SHA256]::Create(); try { return (($hash.ComputeHash([IO.File]::ReadAllBytes($Path)) | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $hash.Dispose() } }
function Assert-CodexGraftArchive([string]$Tar, [string]$PackageFile) {
  $entries = @(& $Tar '-tf' $PackageFile); if ($LASTEXITCODE -ne 0 -or $entries.Count -eq 0) { throw 'package archive cannot be listed' }
  foreach ($entry in $entries) {
    if ([string]::IsNullOrWhiteSpace($entry) -or $entry.Contains([char]0) -or $entry.Contains('\') -or $entry.StartsWith('/') -or $entry -match '^[A-Za-z]:' -or $entry -match '(^|/)\.\.?(/|$)') { throw 'package archive contains an unsafe path' }
  }
  $details = @(& $Tar '-tvf' $PackageFile); if ($LASTEXITCODE -ne 0 -or $details.Count -ne $entries.Count) { throw 'package archive metadata cannot be validated' }
  foreach ($detail in $details) {
    if ($detail -notmatch '^[-d][rwxStTs-]{9}\s' -or $detail -match '\s(?:->|link to)\s') { throw 'package archive contains an unsafe entry type or link' }
  }
}

function Assert-CodexGraftExtracted([string]$Directory, [string]$Version) {
  foreach ($item in @(Get-ChildItem -LiteralPath $Directory -Recurse -Force -ErrorAction Stop)) { if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'package extraction contains a reparse point' } }
  $package = Join-Path $Directory 'package'
  foreach ($required in @((Join-Path $package 'package.json'), (Join-Path $package '.codex-plugin\plugin.json'), (Join-Path $package '.mcp.json'), (Join-Path $package 'skills\codex-graft\SKILL.md'))) { if (-not (Test-Path -LiteralPath $required -PathType Leaf)) { throw "package is missing required file $required" } }
  try { $manifest = Get-Content -LiteralPath (Join-Path $package 'package.json') -Raw | ConvertFrom-Json; $plugin = Get-Content -LiteralPath (Join-Path $package '.codex-plugin\plugin.json') -Raw | ConvertFrom-Json } catch { throw 'package manifest is malformed' }
  if ($manifest.name -ne '@iammedved/codex-graft' -or $manifest.version -ne $Version -or $plugin.name -ne 'codex-graft' -or $plugin.version -ne $Version) { throw 'package manifests do not match the requested version' }
}

function Assert-CodexGraftStoredPackage([string]$Root, $Record) {
  $null = Get-CodexGraftRecord $Root $Record 'stored package'
  $tgz = Join-Path $Root ($Record.packagePath -replace '/', [IO.Path]::DirectorySeparatorChar)
  if ((Get-CodexGraftSha256 $tgz) -ne $Record.sha256) { throw 'stored package SHA256 mismatch' }
  Assert-CodexGraftExtracted (Split-Path -Parent $tgz) $Record.version
}

function Install-CodexGraftPackage([string]$Root, [string]$PackageFile, [string]$ExpectedSha256, [string]$Version) {
  if (-not (Test-CodexGraftVersion $Version) -or $ExpectedSha256 -notmatch '^[a-f0-9]{64}$' -or -not (Test-Path -LiteralPath $PackageFile -PathType Leaf)) { throw 'Apply requires verified PackageFile, lowercase ExpectedSha256, and stable Version' }
  if ((Get-CodexGraftSha256 $PackageFile) -ne $ExpectedSha256) { throw 'package SHA256 mismatch' }
  $tar = Get-CodexGraftTar; Assert-CodexGraftArchive $tar $PackageFile
  New-Item -ItemType Directory -Path $Root -Force | Out-Null
  $state = Get-CodexGraftState $Root; $packages = Join-Path $Root 'packages'; New-Item -ItemType Directory -Path $packages -Force | Out-Null
  $destination = Join-Path $packages $Version
  if (Test-Path -LiteralPath $destination) {
    $record = [pscustomobject]@{ version=$Version; sha256=$ExpectedSha256; packagePath="packages/$Version/package.tgz"; verifiedAtUtc='1970-01-01T00:00:00Z' }
    Assert-CodexGraftStoredPackage $Root $record
    $record.verifiedAtUtc = [DateTime]::UtcNow.ToString('o')
  } else {
    $stage = Join-Path $Root ('.staging-' + [guid]::NewGuid().ToString('N'))
    try {
      New-Item -ItemType Directory -Path $stage -ErrorAction Stop | Out-Null
      & $tar '--no-same-owner' '--no-same-permissions' '-xf' $PackageFile '-C' $stage; if ($LASTEXITCODE -ne 0) { throw 'package archive cannot be extracted' }
      Assert-CodexGraftExtracted $stage $Version
      Copy-Item -LiteralPath $PackageFile -Destination (Join-Path $stage 'package.tgz') -ErrorAction Stop
      Move-Item -LiteralPath $stage -Destination $destination -ErrorAction Stop
    } finally { if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue } }
    $record = [pscustomobject]@{ version=$Version; sha256=$ExpectedSha256; packagePath="packages/$Version/package.tgz"; verifiedAtUtc=[DateTime]::UtcNow.ToString('o') }
  }
  $next = [pscustomobject]@{ schemaVersion=1; current=$record; previous=$(if ($null -eq $state) { $null } else { $state.current }) }
  Write-CodexGraftState $Root $next; return $next
}

function Rollback-CodexGraftPackage([string]$Root) {
  $state = Get-CodexGraftState $Root; if ($null -eq $state.previous) { throw 'rollback requires a valid previous package' }
  Assert-CodexGraftStoredPackage $Root $state.previous
  $next = [pscustomobject]@{ schemaVersion=1; current=$state.previous; previous=$state.current }; Write-CodexGraftState $Root $next; return $next
}

Export-ModuleMember -Function Test-CodexGraftVersion,Get-CodexGraftStateRoot,New-CodexGraftPlan,Get-CodexGraftReleaseCheck,Get-CodexGraftState,Install-CodexGraftPackage,Rollback-CodexGraftPackage
