Set-StrictMode -Version Latest

function Test-CodexGraftTaskTempPath([string]$Path) {
  $full=[IO.Path]::GetFullPath($Path).TrimEnd('\'); $temp=[IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
  return $full.StartsWith($temp + '\', [StringComparison]::OrdinalIgnoreCase)
}
function Get-CodexGraftTaskIdentity() { return [Security.Principal.WindowsIdentity]::GetCurrent().User.Value }
function Get-CodexGraftTaskXml([string]$UpdaterPath, [string]$UserId) {
  if (-not [IO.Path]::IsPathRooted($UpdaterPath)) { throw 'UpdaterPath must be absolute' }
  $escape = { param($v) [Security.SecurityElement]::Escape($v) }
  $path = & $escape ([IO.Path]::GetFullPath($UpdaterPath)); $sid = & $escape $UserId; $work = & $escape (Split-Path -Parent $UpdaterPath)
  $args = & $escape ('-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + [IO.Path]::GetFullPath($UpdaterPath) + '"')
  return "<?xml version=`"1.0`" encoding=`"UTF-16`"?><Task version=`"1.4`" xmlns=`"http://schemas.microsoft.com/windows/2004/02/mit/task`"><RegistrationInfo><Author>CodexGraft</Author><URI>\CodexGraft\CodexGraft-Check</URI></RegistrationInfo><Principals><Principal id=`"Author`"><UserId>$sid</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals><Triggers><TimeTrigger><StartBoundary>2020-01-01T00:00:00</StartBoundary><Repetition><Interval>PT72H</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition></TimeTrigger></Triggers><Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><StartWhenAvailable>true</StartWhenAvailable><ExecutionTimeLimit>PT30M</ExecutionTimeLimit></Settings><Actions Context=`"Author`"><Exec><Command>C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe</Command><Arguments>$args</Arguments><WorkingDirectory>$work</WorkingDirectory></Exec></Actions></Task>"
}
function Test-CodexGraftOwnedTaskXml([string]$Xml, [string]$UpdaterPath) {
  try { [xml]$doc=$Xml } catch { return $false }
  $n=$doc.DocumentElement; if ($null -eq $n) { return $false }
  $ns=New-Object Xml.XmlNamespaceManager($doc.NameTable); $ns.AddNamespace('t',$n.NamespaceURI)
  $value = { param([string]$Path) $nodes=$doc.SelectNodes($Path,$ns); if ($nodes.Count -ne 1) { return $null }; return $nodes[0].InnerText }
  $expectedPath=[IO.Path]::GetFullPath($UpdaterPath); $expectedArgs='-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $expectedPath + '"'
  $checks = @(
    @('//t:RegistrationInfo/t:Author','CodexGraft'), @('//t:RegistrationInfo/t:URI','\CodexGraft\CodexGraft-Check'),
    @('//t:Principals/t:Principal/t:UserId',(Get-CodexGraftTaskIdentity)), @('//t:Principals/t:Principal/t:LogonType','InteractiveToken'),
    @('//t:Principals/t:Principal/t:RunLevel','LeastPrivilege'), @('//t:Triggers/t:TimeTrigger/t:Repetition/t:Interval','PT72H'),
    @('//t:Settings/t:StartWhenAvailable','true'), @('//t:Settings/t:MultipleInstancesPolicy','IgnoreNew'),
    @('//t:Settings/t:ExecutionTimeLimit','PT30M'), @('//t:Actions/t:Exec/t:Command','C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe'),
    @('//t:Actions/t:Exec/t:Arguments',$expectedArgs), @('//t:Actions/t:Exec/t:WorkingDirectory',(Split-Path -Parent $expectedPath))
  )
  if ($doc.SelectNodes('//t:Principals/t:Principal',$ns).Count -ne 1 -or $doc.SelectNodes('//t:Triggers/*',$ns).Count -ne 1 -or $doc.SelectNodes('//t:Actions/*',$ns).Count -ne 1) { return $false }
  foreach ($check in $checks) { if ((& $value $check[0]) -cne $check[1]) { return $false } }
  return $true
}
function Get-CodexGraftTestTaskFile([string]$Store) {
  if (-not (Test-CodexGraftTaskTempPath $Store)) { throw 'TestTaskStore must be contained by the OS temporary directory' }
  New-Item -ItemType Directory -Path $Store -Force | Out-Null; return (Join-Path $Store 'CodexGraft-Check.xml')
}
Export-ModuleMember -Function Get-CodexGraftTaskIdentity,Get-CodexGraftTaskXml,Test-CodexGraftOwnedTaskXml,Get-CodexGraftTestTaskFile
