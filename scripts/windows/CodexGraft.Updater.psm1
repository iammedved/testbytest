Set-StrictMode -Version Latest
function Test-CodexGraftVersion([string]$Version) { return $Version -match '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' }
function Get-CodexGraftStateRoot([string]$StateRoot) { if ($StateRoot) { return [IO.Path]::GetFullPath($StateRoot) }; return (Join-Path $env:LOCALAPPDATA 'CodexGraft') }
function New-CodexGraftPlan([string]$StateRoot) { [pscustomobject]@{ action='check'; stateRoot=(Get-CodexGraftStateRoot $StateRoot); requiresCodexActivation=$true; message='requires verified PackageFile, ExpectedSha256, and stable Version' } }
Export-ModuleMember -Function Test-CodexGraftVersion,Get-CodexGraftStateRoot,New-CodexGraftPlan
