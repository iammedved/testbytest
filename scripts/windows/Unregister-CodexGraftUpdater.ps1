[CmdletBinding(SupportsShouldProcess=$true)] param([switch]$Apply,[string]$TestTaskStore)
Set-StrictMode -Version Latest
Import-Module (Join-Path $PSScriptRoot 'CodexGraft.Task.psm1') -Force
$updater=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'Update-CodexGraft.ps1'))
if (-not $Apply -or $WhatIfPreference) { '{"action":"check","task":"\\CodexGraft\\CodexGraft-Check"}'; exit 0 }
if ($TestTaskStore) { $file=Get-CodexGraftTestTaskFile $TestTaskStore; if (-not (Test-Path -LiteralPath $file)) { '{"action":"absent"}'; exit 0 }; $xml=Get-Content -LiteralPath $file -Raw; if (-not (Test-CodexGraftOwnedTaskXml $xml $updater)) { throw 'existing task is not owned by CodexGraft' }; Remove-Item -LiteralPath $file -Force; '{"action":"unregistered"}'; exit 0 }
if (-not $PSCmdlet.ShouldProcess('\CodexGraft\CodexGraft-Check','unregister scheduled task')) { exit 0 }
$existing=Get-ScheduledTask -TaskName 'CodexGraft-Check' -TaskPath '\CodexGraft\' -ErrorAction SilentlyContinue
if (-not $existing) { '{"action":"absent"}'; exit 0 }; $existingXml=Export-ScheduledTask -TaskName 'CodexGraft-Check' -TaskPath '\CodexGraft\'; if (-not (Test-CodexGraftOwnedTaskXml $existingXml $updater)) { throw 'existing task is not owned by CodexGraft' }
Unregister-ScheduledTask -TaskName 'CodexGraft-Check' -TaskPath '\CodexGraft\' -Confirm:$false; '{"action":"unregistered"}'
