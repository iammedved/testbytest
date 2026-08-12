[CmdletBinding(SupportsShouldProcess=$true)] param([switch]$Apply,[switch]$Rollback,[string]$PackageFile,[string]$ExpectedSha256,[string]$Version,[string]$StateRoot)
Set-StrictMode -Version Latest
Import-Module (Join-Path $PSScriptRoot 'CodexGraft.Updater.psm1') -Force
$plan=New-CodexGraftPlan $StateRoot
if (-not $Apply -or $WhatIfPreference) { $plan | ConvertTo-Json -Compress; exit 0 }
if (-not $PackageFile -or -not (Test-Path -LiteralPath $PackageFile -PathType Leaf) -or $ExpectedSha256 -notmatch '^[a-f0-9]{64}$' -or -not (Test-CodexGraftVersion $Version)) { throw 'Apply requires verified PackageFile, lowercase ExpectedSha256, and stable Version' }
if (-not $PSCmdlet.ShouldProcess((Get-CodexGraftStateRoot $StateRoot),'install verified package')) { exit 0 }
$actual=(Get-FileHash -LiteralPath $PackageFile -Algorithm SHA256).Hash.ToLowerInvariant(); if ($actual -ne $ExpectedSha256) { throw 'package SHA256 mismatch' }
throw 'Package activation requires a validated archive implementation; no state was changed'
