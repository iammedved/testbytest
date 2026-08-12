[CmdletBinding(SupportsShouldProcess=$true)]
param(
  [switch]$Apply, [switch]$Rollback, [string]$PackageFile, [string]$ExpectedSha256,
  [string]$Version, [string]$TestStateRoot, [switch]$AllowTestStateRoot,
  [switch]$ActivateCodex, [string]$CodexPath, [string]$TestReleaseMetadataFile,
  [string]$TestReleaseChecksumFile
)
Set-StrictMode -Version Latest
Import-Module (Join-Path $PSScriptRoot 'CodexGraft.Updater.psm1') -Force
$root = Get-CodexGraftStateRoot $TestStateRoot $AllowTestStateRoot
$plan = New-CodexGraftPlan $TestStateRoot $AllowTestStateRoot
if (-not $Apply -or $WhatIfPreference) {
  Get-CodexGraftReleaseCheck $root $TestReleaseMetadataFile $TestReleaseChecksumFile | ConvertTo-Json -Compress
  exit 0
}
if (-not $PSCmdlet.ShouldProcess($root, $(if ($Rollback) { 'rollback verified package' } else { 'install verified package' }))) { exit 0 }
if ($Rollback) {
  if ($PackageFile -or $ExpectedSha256 -or $Version) { throw 'Rollback does not accept PackageFile, ExpectedSha256, or Version' }
  $state = Rollback-CodexGraftPackage $root
} else {
  $state = Install-CodexGraftPackage $root $PackageFile $ExpectedSha256 $Version
}
$activation = $false
if ($ActivateCodex) {
  if (-not $CodexPath -or -not [IO.Path]::IsPathRooted($CodexPath) -or -not (Test-Path -LiteralPath $CodexPath -PathType Leaf)) { throw 'ActivateCodex requires an existing absolute CodexPath' }
  $marketplace = Join-Path $root ('packages' + [IO.Path]::DirectorySeparatorChar + $state.current.version)
  try {
    & $CodexPath 'plugin' 'marketplace' 'add' $marketplace
    if ($LASTEXITCODE -ne 0) { throw 'Codex marketplace activation failed' }
    & $CodexPath 'plugin' 'add' 'codex-graft@codex-graft-community'
    if ($LASTEXITCODE -ne 0) { throw 'Codex plugin activation failed' }
    $activation = $true
  } catch { [pscustomobject]@{ installed=$true; codexActivation=$false; activationError=$_.Exception.Message } | ConvertTo-Json -Compress; exit 1 }
}
$command = $null
if (-not $activation) { $command = 'codex plugin marketplace add <absolute-package-dir>; codex plugin add codex-graft@codex-graft-community' }
[pscustomobject]@{ installed=$true; version=$state.current.version; codexActivation=$activation; requiresCodexActivation=(-not $activation); command=$command } | ConvertTo-Json -Compress
