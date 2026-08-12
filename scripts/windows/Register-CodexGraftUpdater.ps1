[CmdletBinding(SupportsShouldProcess=$true)] param([switch]$Apply,[switch]$OutputXml,[string]$TaskXmlPath,[string]$TestTaskStore)
Set-StrictMode -Version Latest
Import-Module (Join-Path $PSScriptRoot 'CodexGraft.Task.psm1') -Force
$updater=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'Update-CodexGraft.ps1')); $xml=Get-CodexGraftTaskXml $updater (Get-CodexGraftTaskIdentity)
if ($TaskXmlPath) { if (-not [IO.Path]::IsPathRooted($TaskXmlPath)) { throw 'TaskXmlPath must be absolute' }; [IO.File]::WriteAllText([IO.Path]::GetFullPath($TaskXmlPath),$xml,(New-Object Text.UnicodeEncoding($false,$true))); if ($OutputXml) { $xml }; exit 0 }
if ($OutputXml -or -not $Apply -or $WhatIfPreference) { $xml; exit 0 }
if ($TestTaskStore) {
  $file=Get-CodexGraftTestTaskFile $TestTaskStore
  if (Test-Path -LiteralPath $file) { $old=Get-Content -LiteralPath $file -Raw; if (-not (Test-CodexGraftOwnedTaskXml $old $updater)) { throw 'existing task is not owned by CodexGraft' }; if ($old -eq $xml) { '{"action":"unchanged"}'; exit 0 } }
  [IO.File]::WriteAllText($file,$xml,(New-Object Text.UnicodeEncoding($false,$true))); '{"action":"registered"}'; exit 0
}
if (-not $PSCmdlet.ShouldProcess('\CodexGraft\CodexGraft-Check','register scheduled task')) { exit 0 }
$existing=Get-ScheduledTask -TaskName 'CodexGraft-Check' -TaskPath '\CodexGraft\' -ErrorAction SilentlyContinue
if ($existing) { if (-not (Test-CodexGraftOwnedTaskXml $existing.Xml $updater)) { throw 'existing task is not owned by CodexGraft' }; if ($existing.Xml -eq $xml) { '{"action":"unchanged"}'; exit 0 } }
Register-ScheduledTask -TaskName 'CodexGraft-Check' -TaskPath '\CodexGraft\' -Xml $xml -User (Get-CodexGraftTaskIdentity) -Force | Out-Null; '{"action":"registered"}'
