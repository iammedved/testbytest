[CmdletBinding(SupportsShouldProcess=$true)] param([switch]$Apply)
Set-StrictMode -Version Latest
if (-not $Apply -or $WhatIfPreference) { '{"action":"check","task":"\\CodexGraft\\CodexGraft-Check"}'; exit 0 }
throw 'Scheduled task removal requires explicit host integration; no task was changed'
