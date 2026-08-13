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
    param([string]$LauncherPath, [string]$RepositoryRoot, [string]$CacheRoot, [string]$BridgeRoot)
    $q = { param($v) "'" + $v.Replace("'", "''") + "'" }
    return '# codex-graft-project-bridge:v1' + "`r`n" + '[mcp_servers.codex-graft]' + "`r`n" + 'command = "powershell.exe"' + "`r`n" + 'args = [' + "`r`n" +
        '  "-NoProfile",' + "`r`n" + '  "-ExecutionPolicy",' + "`r`n" + '  "Bypass",' + "`r`n" + '  "-File",' + "`r`n" +
        '  ' + (& $q $LauncherPath) + ',' + "`r`n" + '  "-RepositoryRoot",' + "`r`n" + '  ' + (& $q $RepositoryRoot) + ',' + "`r`n" +
        '  "-CacheRoot",' + "`r`n" + '  ' + (& $q $CacheRoot) + ',' + "`r`n" + ']' + "`r`n" + 'cwd = ' + (& $q $BridgeRoot) + "`r`n" + 'required = true' + "`r`n" + 'tool_timeout_sec = 30' + "`r`n"
}

function Get-CodexGraftConfigState {
    param([string]$Text)
    $marker = '# codex-graft-project-bridge:v1'
    $markers = ([regex]::Matches($Text, [regex]::Escape($marker))).Count
    $headers = [regex]::Matches($Text, '(?m)^\[mcp_servers\.codex-graft(?:\.env)?\][ \t]*\r?$')
    if ($markers -gt 1 -or $headers.Count -gt 2) { throw 'Duplicate or ambiguous codex-graft TOML' }
    if ($headers.Count -eq 2 -and ($headers[0].Value.Trim() -ne '[mcp_servers.codex-graft]' -or $headers[1].Value.Trim() -ne '[mcp_servers.codex-graft.env]')) { throw 'Duplicate codex-graft section' }
    if ($headers.Count -eq 0) { if ($markers) { throw 'Managed marker has no section' }; return [pscustomobject]@{ HasOwnedBlock=$false; Legacy=$false; Start=-1; End=-1 } }
    if ($headers[0].Value.Trim() -ne '[mcp_servers.codex-graft]') { throw 'Malformed codex-graft TOML' }
    $start = if ($markers) { $Text.IndexOf($marker) } else { $headers[0].Index }
    if ($markers -and $markers -ne 1 -or ($markers -and $Text.IndexOf($marker) -gt $headers[0].Index)) { throw 'Malformed managed marker' }
    if ($headers.Count -eq 2) { $base = $headers[1].Index + $headers[1].Length; $next = [regex]::Match($Text.Substring($base), '(?m)^\['); $end = if ($next.Success) { $base + $next.Index } else { $Text.Length } } else { $base = $headers[0].Index + $headers[0].Length; $next = [regex]::Match($Text.Substring($base), '(?m)^\['); $end = if ($next.Success) { $base + $next.Index } else { $Text.Length } }
    $span = $Text.Substring($start, $end - $start).TrimEnd("`r", "`n")
    if ($markers) {
        if ($headers.Count -ne 1 -or $span -notmatch '(?s)^# codex-graft-project-bridge:v1\r?\n\[mcp_servers\.codex-graft\]\r?\ncommand = "powershell\.exe"\r?\nargs = \[.*?\]\r?\ncwd = .+?\r?\nrequired = true\r?\ntool_timeout_sec = 30$') { throw 'Unknown keys or malformed managed codex-graft block' }
        return [pscustomobject]@{ HasOwnedBlock=$true; Legacy=$false; Start=$start; End=$end }
    }
    $legacyLines = @($span -split "`r?`n" | Where-Object { $_ -ne '' })
    if ($headers.Count -ne 2 -or $legacyLines.Count -ne 8 -or $legacyLines[0] -ne '[mcp_servers.codex-graft]' -or $legacyLines[1] -ne 'command = "node"' -or $legacyLines[2] -notmatch '^args = \[.*dist\\+cli\.js.*"mcp".*\]$' -or $legacyLines[3] -notmatch '^cwd = .+$' -or $legacyLines[4] -ne 'required = true' -or $legacyLines[5] -ne 'tool_timeout_sec = 30' -or $legacyLines[6] -ne '[mcp_servers.codex-graft.env]' -or $legacyLines[7] -notmatch '^CODEX_GRAFT_CACHE_ROOT = .+$') { throw 'Unowned codex-graft section is not an exact legacy launcher block' }
    return [pscustomobject]@{ HasOwnedBlock=$false; Legacy=$true; Start=$start; End=$end }
}

function Set-CodexGraftAtomicText {
    param([string]$Path, [string]$Text)
    $directory = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $directory)) { [IO.Directory]::CreateDirectory($directory) | Out-Null }
    $temporary = Join-Path $directory ('.codex-graft-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    try { [IO.File]::WriteAllText($temporary, $Text, [Text.UTF8Encoding]::new($false)); Move-Item -LiteralPath $temporary -Destination $Path -Force } finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force } }
}

function Install-CodexGraftAtomicFile {
    param([Parameter(Mandatory)][string]$Source, [Parameter(Mandatory)][string]$Destination)
    $temporary = Join-Path (Split-Path -Parent $Destination) ('.codex-graft-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    try { [IO.File]::Copy($Source, $temporary, $true); Move-Item -LiteralPath $temporary -Destination $Destination -Force } finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force } }
}

function Protect-CodexGraftBridge {
    param([Parameter(Mandatory)][string]$BridgeRoot)
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
    foreach ($item in @((Get-Item -LiteralPath $BridgeRoot)) + @(Get-ChildItem -LiteralPath $BridgeRoot -Force -Recurse)) {
        $acl = $item.GetAccessControl()
        $acl.SetAccessRuleProtection($true, $false)
        foreach ($principal in @($identity, (New-Object Security.Principal.SecurityIdentifier('S-1-5-18')))) {
            $inheritance = if ($item.PSIsContainer) { [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit' } else { [Security.AccessControl.InheritanceFlags]::None }
            $rule = New-Object Security.AccessControl.FileSystemAccessRule($principal, [Security.AccessControl.FileSystemRights]::FullControl, $inheritance, [Security.AccessControl.PropagationFlags]::None, [Security.AccessControl.AccessControlType]::Allow)
            [void]$acl.AddAccessRule($rule)
        }
        $item.SetAccessControl($acl)
    }
}

function Test-CodexGraftBridgeOwnership {
    param([Parameter(Mandatory)][string]$BridgeRoot)
    $marker = Join-Path $BridgeRoot '.codex-graft-bridge-v1'; $launcher = Join-Path $BridgeRoot 'Start-CodexGraftMcp.ps1'
    if (-not (Test-Path -LiteralPath $marker) -or -not (Test-Path -LiteralPath $launcher) -or [IO.File]::ReadAllText($marker) -ne "codex-graft-bridge:v1`n") { return $false }
    $allowed = @([Security.Principal.WindowsIdentity]::GetCurrent().User.Value, 'S-1-5-18')
    foreach ($item in @((Get-Item -LiteralPath $BridgeRoot)) + @(Get-ChildItem -LiteralPath $BridgeRoot -Force -Recurse)) { if ($item.Name -notin @('.codex-graft-bridge-v1', 'Start-CodexGraftMcp.ps1', (Split-Path -Leaf $BridgeRoot))) { return $false }; if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { return $false }; $acl=$item.GetAccessControl(); if (-not $acl.AreAccessRulesProtected -or @($acl.Access | Where-Object { $_.AccessControlType -ne 'Allow' -or $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -notin $allowed }).Count) { return $false } }
    return $true
}

Export-ModuleMember -Function Resolve-CodexGraftLocalPath,Test-CodexGraftTestPath,ConvertTo-CodexGraftTomlString,New-CodexGraftBlock,Get-CodexGraftConfigState,Set-CodexGraftAtomicText,Install-CodexGraftAtomicFile,Protect-CodexGraftBridge,Test-CodexGraftBridgeOwnership
