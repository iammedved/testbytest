[CmdletBinding(SupportsShouldProcess=$true)] param([switch]$Apply,[string]$PackageFile,[string]$ExpectedSha256,[string]$Version,[string]$StateRoot)
& (Join-Path $PSScriptRoot 'Update-CodexGraft.ps1') @PSBoundParameters
