[CmdletBinding(SupportsShouldProcess=$true)] param([switch]$Apply,[string]$PackageFile,[string]$ExpectedSha256,[string]$Version,[string]$TestStateRoot,[switch]$AllowTestStateRoot,[switch]$ActivateCodex,[string]$CodexPath)
& (Join-Path $PSScriptRoot 'Update-CodexGraft.ps1') @PSBoundParameters
