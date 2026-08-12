[CmdletBinding(SupportsShouldProcess=$true)] param([switch]$Apply,[switch]$OutputXml)
Set-StrictMode -Version Latest
$xml='<Task><Principals><Principal><LogonType>InteractiveToken</LogonType><RunLevel>Limited</RunLevel></Principal></Principals><Triggers><TimeTrigger><Repetition><Interval>PT72H</Interval></Repetition></TimeTrigger></Triggers><Settings><StartWhenAvailable>true</StartWhenAvailable><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy></Settings><Actions><Exec><Command>powershell.exe</Command><Arguments>-NoProfile -ExecutionPolicy Bypass -File Update-CodexGraft.ps1</Arguments></Exec></Actions></Task>'
if ($OutputXml -or -not $Apply -or $WhatIfPreference) { $xml; exit 0 }
throw 'Scheduled task registration requires explicit host integration; no task was changed'
