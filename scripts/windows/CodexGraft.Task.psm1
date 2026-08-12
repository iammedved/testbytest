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
  $author=$doc.SelectSingleNode('//t:RegistrationInfo/t:Author',$ns); $uri=$doc.SelectSingleNode('//t:RegistrationInfo/t:URI',$ns); $cmd=$doc.SelectSingleNode('//t:Actions/t:Exec/t:Command',$ns); $arg=$doc.SelectSingleNode('//t:Actions/t:Exec/t:Arguments',$ns)
  if ($null -eq $author -or $null -eq $uri -or $null -eq $cmd -or $null -eq $arg) { return $false }
  $expected='-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + [IO.Path]::GetFullPath($UpdaterPath) + '"'
  return $author.InnerText -eq 'CodexGraft' -and $uri.InnerText -eq '\CodexGraft\CodexGraft-Check' -and $cmd.InnerText -eq 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -and $arg.InnerText -eq $expected
}
function Get-CodexGraftTestTaskFile([string]$Store) {
  if (-not (Test-CodexGraftTaskTempPath $Store)) { throw 'TestTaskStore must be contained by the OS temporary directory' }
  New-Item -ItemType Directory -Path $Store -Force | Out-Null; return (Join-Path $Store 'CodexGraft-Check.xml')
}
Export-ModuleMember -Function Get-CodexGraftTaskIdentity,Get-CodexGraftTaskXml,Test-CodexGraftOwnedTaskXml,Get-CodexGraftTestTaskFile
