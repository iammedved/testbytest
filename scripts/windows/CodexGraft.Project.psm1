Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Resolve-CodexGraftLocalPath {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Label, [switch]$MustExist, [switch]$Directory)
    if ([string]::IsNullOrWhiteSpace($Path) -or $Path -match '[\x00-\x1f]' -or $Path -match '^[\\]{2}') { throw "$Label must be an absolute local path" }
    if (-not [IO.Path]::IsPathRooted($Path) -or $Path -notmatch '^[A-Za-z]:\\') { throw "$Label must be an absolute local path" }
    $full = [IO.Path]::GetFullPath($Path)
    if ($MustExist -and -not (Test-Path -LiteralPath $full)) { throw "$Label does not exist" }
    if ($MustExist) {
        $cursor = [IO.Path]::GetPathRoot($full)
        foreach ($part in $full.Substring($cursor.Length).TrimStart('\').Split('\')) {
            if (-not $part) { continue }
            $cursor = Join-Path $cursor $part
            if (([IO.File]::GetAttributes($cursor) -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "$Label contains a reparse point" }
        }
        if ($Directory -and -not (([IO.File]::GetAttributes($full) -band [IO.FileAttributes]::Directory))) { throw "$Label must be a directory" }
    }
    $root = [IO.Path]::GetPathRoot($full)
    if ($full.Length -gt $root.Length) { return $full.TrimEnd('\') }
    return $full
}

function Test-CodexGraftTestPath { param([string]$Path) $temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'; return $Path.StartsWith($temp, [StringComparison]::OrdinalIgnoreCase) }
function ConvertTo-CodexGraftTomlString { param([string]$Value) return '"' + $Value.Replace('\', '\\').Replace('"', '\"') + '"' }

function New-CodexGraftBlock {
    param([string]$LauncherPath, [string]$RepositoryRoot, [string]$CacheRoot)
    $args = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $LauncherPath, '-RepositoryRoot', $RepositoryRoot, '-CacheRoot', $CacheRoot) | ForEach-Object { ConvertTo-CodexGraftTomlString $_ }
    return '# codex-graft:begin' + "`r`n" + '[mcp_servers.codex-graft]' + "`r`n" + 'command = "powershell.exe"' + "`r`n" + 'args = [' + ($args -join ', ') + ']' + "`r`n" + '# codex-graft:end' + "`r`n"
}

function Get-CodexGraftConfigState {
    param([string]$Text)
    $begin = '# codex-graft:begin'; $end = '# codex-graft:end'
    $begins = ([regex]::Matches($Text, [regex]::Escape($begin))).Count
    $ends = ([regex]::Matches($Text, [regex]::Escape($end))).Count
    if ($begins -gt 1 -or $ends -gt 1 -or $begins -ne $ends) { throw 'Duplicate or malformed codex-graft marker' }
    $sections = ([regex]::Matches($Text, '(?m)^\[mcp_servers\.codex-graft\]\s*$')).Count
    if ($sections -gt 1 -or ($sections -eq 1 -and $begins -ne 1)) { throw 'Duplicate or unowned codex-graft section' }
    if ($Text -match '(?m)^\s*GRAFT_ROOT\s*=') { throw 'GRAFT_ROOT is not permitted' }
    if ($begins -eq 1) {
        $start = $Text.IndexOf($begin); $endAt = $Text.IndexOf($end) + $end.Length
        $owned = $Text.Substring($start, $endAt - $start) -split "`r?`n"
        if ($owned.Count -ne 5 -or $owned[1] -ne '[mcp_servers.codex-graft]' -or $owned[2] -ne 'command = "powershell.exe"' -or $owned[3] -notmatch '^args = \[.+\]$') { throw 'Unknown keys or malformed managed codex-graft block' }
        return [pscustomobject]@{ HasOwnedBlock = $true; Start = $start; End = $endAt; Legacy = $false }
    }
    if ($sections -eq 1) {
        $match = [regex]::Match($Text, '(?ms)^\[mcp_servers\.codex-graft\]\r?\ncommand\s*=\s*"node"\r?\nargs\s*=\s*\["[^"\r\n]*\\\d+\.\d+\.\d+\\dist\\cli\.js",\s*"mcp",\s*"[^"\r\n]+"\]\s*(?=^\[|\z)')
        if (-not $match.Success) { throw 'Unowned codex-graft section is not an exact legacy launcher block' }
        return [pscustomobject]@{ HasOwnedBlock = $false; Start = $match.Index; End = $match.Index + $match.Length; Legacy = $true }
    }
    return [pscustomobject]@{ HasOwnedBlock = $false; Start = -1; End = -1; Legacy = $false }
}

function Set-CodexGraftAtomicText {
    param([string]$Path, [string]$Text)
    $directory = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $directory)) { [IO.Directory]::CreateDirectory($directory) | Out-Null }
    $temporary = Join-Path $directory ('.codex-graft-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    try { [IO.File]::WriteAllText($temporary, $Text, [Text.UTF8Encoding]::new($false)); Move-Item -LiteralPath $temporary -Destination $Path -Force } finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force } }
}

function Protect-CodexGraftBridge {
    param([Parameter(Mandatory)][string]$BridgeRoot)
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($principal in @($identity, (New-Object Security.Principal.SecurityIdentifier('S-1-5-18')))) {
        $rule = New-Object Security.AccessControl.FileSystemAccessRule($principal, [Security.AccessControl.FileSystemRights]::FullControl, [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit', [Security.AccessControl.PropagationFlags]::None, [Security.AccessControl.AccessControlType]::Allow)
        [void]$acl.AddAccessRule($rule)
    }
    ([IO.DirectoryInfo]$BridgeRoot).SetAccessControl($acl)
}

function Test-CodexGraftBridgeOwnership {
    param([Parameter(Mandatory)][string]$BridgeRoot)
    $marker = Join-Path $BridgeRoot '.codex-graft-owner.json'; $launcher = Join-Path $BridgeRoot 'Start-CodexGraftMcp.ps1'
    if (-not (Test-Path -LiteralPath $marker) -or -not (Test-Path -LiteralPath $launcher)) { return $false }
    foreach ($item in @(Get-ChildItem -LiteralPath $BridgeRoot -Force)) { if ($item.Name -notin @('.codex-graft-owner.json', 'Start-CodexGraftMcp.ps1')) { return $false }; if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { return $false } }
    return $true
}

Export-ModuleMember -Function Resolve-CodexGraftLocalPath,Test-CodexGraftTestPath,ConvertTo-CodexGraftTomlString,New-CodexGraftBlock,Get-CodexGraftConfigState,Set-CodexGraftAtomicText,Protect-CodexGraftBridge,Test-CodexGraftBridgeOwnership
