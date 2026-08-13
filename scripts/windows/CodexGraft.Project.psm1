Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Resolve-CodexGraftLocalPath {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Label, [switch]$MustExist, [switch]$Directory)
    if ([string]::IsNullOrWhiteSpace($Path) -or $Path -match '[\x00-\x1f]' -or $Path -match '^[\\]{2}') { throw "$Label must be an absolute local path" }
    if (-not [IO.Path]::IsPathRooted($Path) -or $Path -notmatch '^[A-Za-z]:\\') { throw "$Label must be an absolute local path" }
    $full = [IO.Path]::GetFullPath($Path)
    $cursor = [IO.Path]::GetPathRoot($full)
    foreach ($part in $full.Substring($cursor.Length).TrimStart('\').Split('\')) {
        if (-not $part) { continue }
        $cursor = Join-Path $cursor $part
        if ((Test-Path -LiteralPath $cursor) -and (([IO.File]::GetAttributes($cursor) -band [IO.FileAttributes]::ReparsePoint) -ne 0)) { throw "$Label contains a reparse point" }
    }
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
    $q = { param($v) ConvertTo-CodexGraftTomlString -Value $v }
    return '# codex-graft-project-bridge:v1' + "`r`n" + '[mcp_servers.codex-graft]' + "`r`n" + 'command = "powershell.exe"' + "`r`n" + 'args = [' + "`r`n" +
        '  "-NoProfile",' + "`r`n" + '  "-ExecutionPolicy",' + "`r`n" + '  "Bypass",' + "`r`n" + '  "-File",' + "`r`n" +
        '  ' + (& $q $LauncherPath) + ',' + "`r`n" + '  "-RepositoryRoot",' + "`r`n" + '  ' + (& $q $RepositoryRoot) + ',' + "`r`n" +
        '  "-CacheRoot",' + "`r`n" + '  ' + (& $q $CacheRoot) + ',' + "`r`n" + ']' + "`r`n" + 'cwd = ' + (& $q $BridgeRoot) + "`r`n" + 'required = true' + "`r`n" + 'tool_timeout_sec = 30' + "`r`n"
}

function Get-CodexGraftLegacyString {
    param([Parameter(Mandatory)][string]$Value)
    if ($Value -match '^"(?<value>[^"]*)"$') { return $Matches.value.Replace('\\', '\') }
    if ($Value -match "^'(?<value>[^']*)'$") { return $Matches.value }
    throw 'Unowned codex-graft section is not an exact legacy launcher block'
}

function Invoke-CodexGraftTomlValidation {
    param([Parameter(Mandatory)][AllowEmptyString()][string]$Text, [string]$ValidatorPath, [int]$TimeoutMilliseconds = 5000)
    $process = $null
    try {
        if ($TimeoutMilliseconds -lt 50 -or $TimeoutMilliseconds -gt 5000) { throw 'invalid timeout' }
        $node = (Get-Command node.exe -CommandType Application -ErrorAction Stop).Source
        $explicitValidator = $PSBoundParameters.ContainsKey('ValidatorPath')
        if (-not $explicitValidator) { $ValidatorPath = Join-Path $PSScriptRoot 'validate-codex-toml.mjs' }
        $validator = Resolve-CodexGraftLocalPath -Path $ValidatorPath -Label 'Validator helper' -MustExist
        if ($validator -match '["\x00-\x1f]' -or $validator.EndsWith('\') -or -not (Test-Path -LiteralPath $validator -PathType Leaf) -or (([IO.File]::GetAttributes($validator) -band [IO.FileAttributes]::ReparsePoint) -ne 0)) { throw 'invalid helper' }
        $allowed = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\') + '\'; $temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
        if (($explicitValidator -and -not $validator.StartsWith($temp, [StringComparison]::OrdinalIgnoreCase)) -or (-not $explicitValidator -and -not $validator.Equals((Join-Path $PSScriptRoot 'validate-codex-toml.mjs'), [StringComparison]::OrdinalIgnoreCase))) { throw 'helper escapes allowed roots' }
        $input = [Text.UTF8Encoding]::new($false).GetBytes($Text)
        if ($input.Length -gt 1048576) { throw 'input exceeds bounds' }
        $info = [Diagnostics.ProcessStartInfo]::new($node); $info.UseShellExecute = $false; $info.CreateNoWindow = $true; $info.RedirectStandardInput = $true; $info.RedirectStandardOutput = $true; $info.RedirectStandardError = $true
        $info.Arguments = '"' + $validator + '"'; $process = [Diagnostics.Process]::new(); $process.StartInfo = $info
        if (-not $process.Start()) { throw 'helper failed to start' }; $deadline = [Diagnostics.Stopwatch]::StartNew()
        $outBuffer = New-Object byte[] 64; $errBuffer = New-Object byte[] 4096; $outChunk = New-Object byte[] 64; $errChunk = New-Object byte[] 4096
        $outTask = $process.StandardOutput.BaseStream.ReadAsync($outChunk, 0, $outChunk.Length); $errTask = $process.StandardError.BaseStream.ReadAsync($errChunk, 0, $errChunk.Length); $writeTask = $process.StandardInput.BaseStream.WriteAsync($input, 0, $input.Length); $stdinClosed = $false; $outCount = 0; $errCount = 0; $outEof = $false; $errEof = $false
        while ((-not $process.HasExited -or -not $outEof -or -not $errEof -or -not $stdinClosed) -and $deadline.ElapsedMilliseconds -lt $TimeoutMilliseconds) {
            if ($writeTask.IsCompleted -and -not $stdinClosed) { [void]$writeTask.Result; $process.StandardInput.Close(); $stdinClosed = $true }
            if ($outTask.IsCompleted -and -not $outEof) { $read = $outTask.Result; if ($read -eq 0) { $outEof = $true } else { if (($outCount + $read) -gt $outBuffer.Length) { throw 'stdout exceeds bounds' }; [Array]::Copy($outChunk, 0, $outBuffer, $outCount, $read); $outCount += $read; $outTask = $process.StandardOutput.BaseStream.ReadAsync($outChunk, 0, $outChunk.Length) } }
            if ($errTask.IsCompleted -and -not $errEof) { $read = $errTask.Result; if ($read -eq 0) { $errEof = $true } else { if (($errCount + $read) -gt $errBuffer.Length) { throw 'stderr exceeds bounds' }; [Array]::Copy($errChunk, 0, $errBuffer, $errCount, $read); $errCount += $read; $errTask = $process.StandardError.BaseStream.ReadAsync($errChunk, 0, $errChunk.Length) } }
            Start-Sleep -Milliseconds 5
        }
        if (-not $process.HasExited -or -not $outEof -or -not $errEof -or -not $stdinClosed) { throw 'helper timed out' }
        $stdout = [Text.UTF8Encoding]::new($false, $true).GetString($outBuffer, 0, $outCount); $stderr = [Text.UTF8Encoding]::new($false, $true).GetString($errBuffer, 0, $errCount)
        if ($process.ExitCode -ne 0 -or $stdout -ne "OK`n" -or $stderr -ne '') { throw 'helper rejected input' }
    } catch { throw 'Invalid TOML configuration' } finally {
        if ($null -ne $process) {
            try {
                $hasExited = $true
                try { $hasExited = $process.HasExited } catch { }
                if (-not $hasExited) {
                    try { $process.Kill() } catch { }
                    try {
                        if (-not $process.WaitForExit(1000)) {
                            try { $process.Kill() } catch { }
                            [void]$process.WaitForExit(500)
                        }
                    } catch { }
                }
            } finally { try { $process.Dispose() } catch { } }
        }
    }
}

function Get-CodexGraftConfigState {
    param([string]$Text, [string]$RepositoryRoot, [string]$CacheRoot, [string]$LauncherPath, [string]$BridgeRoot, [string]$UserProfile)
    Invoke-CodexGraftTomlValidation -Text $Text
    $marker = '# codex-graft-project-bridge:v1'
    $markers = ([regex]::Matches($Text, [regex]::Escape($marker))).Count
    $headers = [regex]::Matches($Text, '(?m)^\[mcp_servers\.codex-graft(?:\.env)?\][ \t]*\r?$')
    $descendantHeaders = [regex]::Matches($Text, '(?m)^\[mcp_servers\.codex-graft\.[^\]\r\n]+\][ \t]*\r?$')
    if (@($descendantHeaders | Where-Object { $_.Value.Trim() -ne '[mcp_servers.codex-graft.env]' }).Count -gt 0 -or ($markers -and $descendantHeaders.Count -gt 0)) { throw 'Unknown or nested codex-graft TOML section' }
    if ($markers -gt 1 -or $headers.Count -gt 2) { throw 'Duplicate or ambiguous codex-graft TOML' }
    if ($headers.Count -eq 2 -and ($headers[0].Value.Trim() -ne '[mcp_servers.codex-graft]' -or $headers[1].Value.Trim() -ne '[mcp_servers.codex-graft.env]')) { throw 'Duplicate codex-graft section' }
    if ($headers.Count -eq 0) { if ($markers) { throw 'Managed marker has no section' }; return [pscustomobject]@{ HasOwnedBlock=$false; Legacy=$false; Start=-1; End=-1 } }
    if ($headers[0].Value.Trim() -ne '[mcp_servers.codex-graft]') { throw 'Malformed codex-graft TOML' }
    $start = if ($markers) { $Text.IndexOf($marker) } else { $headers[0].Index }
    if ($markers -and $markers -ne 1 -or ($markers -and $Text.IndexOf($marker) -gt $headers[0].Index)) { throw 'Malformed managed marker' }
    if ($headers.Count -eq 2) { $base = $headers[1].Index + $headers[1].Length; $next = [regex]::Match($Text.Substring($base), '(?m)^\['); $end = if ($next.Success) { $base + $next.Index } else { $Text.Length } } else { $base = $headers[0].Index + $headers[0].Length; $next = [regex]::Match($Text.Substring($base), '(?m)^\['); $end = if ($next.Success) { $base + $next.Index } else { $Text.Length } }
    if (-not $markers -and $headers.Count -eq 2) {
        $legacyEnd = [regex]::Match($Text.Substring($headers[1].Index), '(?m)^CODEX_GRAFT_CACHE_ROOT = .+$')
        if ($legacyEnd.Success) {
            $legacyAbsoluteEnd = $headers[1].Index + $legacyEnd.Index + $legacyEnd.Length
            $legacyTail = $Text.Substring($legacyAbsoluteEnd, $end - $legacyAbsoluteEnd)
            if (@($legacyTail -split "`r?`n" | Where-Object { $_ -notmatch '^[ \t]*(?:#.*)?$' }).Count -gt 0) { throw 'Unowned codex-graft section contains foreign env keys' }
            $end = $legacyAbsoluteEnd
        }
    }
    $rawSpan = $Text.Substring($start, $end - $start)
    $span = $rawSpan.TrimEnd("`r", "`n")
    $end -= ($rawSpan.Length - $span.Length)
    if ($markers) {
        $expected = (New-CodexGraftBlock -LauncherPath $LauncherPath -RepositoryRoot $RepositoryRoot -CacheRoot $CacheRoot -BridgeRoot $BridgeRoot).TrimEnd("`r", "`n")
        $pattern = (($expected -split "`r`n") | ForEach-Object { [regex]::Escape($_) }) -join '\r?\n'
        $match = [regex]::Match($Text.Substring($start), "\A$pattern")
        if (-not $match.Success) { throw 'Unknown keys or malformed managed codex-graft block' }
        $span = $match.Value; $end = $start + $match.Length
        $normalized = [regex]::Replace($span, "`r`n|`n", "`n")
        $normalizedExpected = [regex]::Replace($expected, "`r`n|`n", "`n")
        if ($headers.Count -ne 1 -or $normalized -cne $normalizedExpected) { throw 'Unknown keys or malformed managed codex-graft block' }
        return [pscustomobject]@{ HasOwnedBlock=$true; Legacy=$false; Start=$start; End=$end }
    }
    $legacyLines = @($span -split "`r?`n" | Where-Object { $_ -ne '' })
    if ($headers.Count -ne 2 -or $legacyLines[0] -ne '[mcp_servers.codex-graft]' -or $legacyLines[1] -ne 'command = "node"') { throw 'Unowned codex-graft section is not an exact legacy launcher block' }
    if ($legacyLines.Count -eq 8) {
        if ($legacyLines[4] -ne 'required = true' -or $legacyLines[5] -ne 'tool_timeout_sec = 30' -or $legacyLines[6] -ne '[mcp_servers.codex-graft.env]') { throw 'Unowned codex-graft section is not an exact legacy launcher block' }
        if ($legacyLines[2] -notmatch '^args = \[\s*(?<cli>"[^"]*")\s*,\s*"mcp"\s*,\s*(?<repository>"[^"]*")\s*\]$') { throw 'Unowned codex-graft section is not an exact legacy launcher block' }
        $cli = Get-CodexGraftLegacyString -Value $Matches.cli
        $repository = Get-CodexGraftLegacyString -Value $Matches.repository
        if (-not $legacyLines[3].StartsWith('cwd = ')) { throw 'Unowned codex-graft section is not an exact legacy launcher block' }
        $cwd = Get-CodexGraftLegacyString -Value $legacyLines[3].Substring(6)
        if (-not $legacyLines[7].StartsWith('CODEX_GRAFT_CACHE_ROOT = ')) { throw 'Unowned codex-graft section is not an exact legacy launcher block' }
        $cache = Get-CodexGraftLegacyString -Value $legacyLines[7].Substring(25)
    } elseif ($legacyLines.Count -eq 12) {
        if ($legacyLines[2] -ne 'args = [' -or $legacyLines[4] -ne '  "mcp",' -or $legacyLines[6] -ne ']' -or $legacyLines[8] -ne 'required = true' -or $legacyLines[9] -ne 'tool_timeout_sec = 30' -or $legacyLines[10] -ne '[mcp_servers.codex-graft.env]') { throw 'Unowned codex-graft section is not an exact legacy launcher block' }
        foreach ($index in @(3, 5)) { if (-not $legacyLines[$index].StartsWith('  ') -or -not $legacyLines[$index].EndsWith(',')) { throw 'Unowned codex-graft section is not an exact legacy launcher block' } }
        $cli = Get-CodexGraftLegacyString -Value $legacyLines[3].Substring(2, $legacyLines[3].Length - 3)
        $repository = Get-CodexGraftLegacyString -Value $legacyLines[5].Substring(2, $legacyLines[5].Length - 3)
        if (-not $legacyLines[7].StartsWith('cwd = ')) { throw 'Unowned codex-graft section is not an exact legacy launcher block' }
        $cwd = Get-CodexGraftLegacyString -Value $legacyLines[7].Substring(6)
        if (-not $legacyLines[11].StartsWith('CODEX_GRAFT_CACHE_ROOT = ')) { throw 'Unowned codex-graft section is not an exact legacy launcher block' }
        $cache = Get-CodexGraftLegacyString -Value $legacyLines[11].Substring(25)
    } else { throw 'Unowned codex-graft section is not an exact legacy launcher block' }
    if ($cli -notmatch '^(?<parent>.+\\(?<version>(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)))\\dist\\cli\.js$') { throw 'Unowned codex-graft section is not an exact legacy launcher block' }
    $legacyParent = $Matches.parent; $expectedParent = (Join-Path $UserProfile '.codex\plugins\cache\codex-graft-community\codex-graft\') + $Matches.version
    if ($repository -ne $RepositoryRoot -or $cache -ne $CacheRoot -or $cwd -ne $legacyParent -or $legacyParent -cne $expectedParent) { throw 'Unowned codex-graft section is not an exact legacy launcher block' }
    return [pscustomobject]@{ HasOwnedBlock=$false; Legacy=$true; Start=$start; End=$end }
}

function Set-CodexGraftAtomicText {
    param([string]$Path, [string]$Text, [switch]$Bom, [switch]$FailBeforeMove, [string]$ProtectedRoot)
    $directory = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $directory)) { [IO.Directory]::CreateDirectory($directory) | Out-Null }
    $temporary = Join-Path $directory ('.codex-graft-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    try { [IO.File]::WriteAllText($temporary, $Text, [Text.UTF8Encoding]::new([bool]$Bom)); if ($ProtectedRoot) { Protect-CodexGraftBridge -BridgeRoot $ProtectedRoot }; if ($FailBeforeMove) { throw 'Atomic test failure before replace' }; Move-Item -LiteralPath $temporary -Destination $Path -Force } finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force } }
}

function Install-CodexGraftAtomicFile {
    param([Parameter(Mandatory)][string]$Source, [Parameter(Mandatory)][string]$Destination, [switch]$FailBeforeMove, [string]$ProtectedRoot)
    $temporary = Join-Path (Split-Path -Parent $Destination) ('.codex-graft-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    try { [IO.File]::Copy($Source, $temporary, $true); if ($ProtectedRoot) { Protect-CodexGraftBridge -BridgeRoot $ProtectedRoot }; if ($FailBeforeMove) { throw 'Atomic launcher test failure before replace' }; Move-Item -LiteralPath $temporary -Destination $Destination -Force } finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force } }
}

function Get-CodexGraftAcl {
    param([Parameter(Mandatory)]$Item)
    if ($Item.PSObject.Methods.Name -contains 'GetAccessControl') { return $Item.GetAccessControl() }
    return [IO.FileSystemAclExtensions]::GetAccessControl($Item)
}

function Set-CodexGraftAcl {
    param([Parameter(Mandatory)]$Item, [Parameter(Mandatory)]$Acl)
    if ($Item.PSObject.Methods.Name -contains 'SetAccessControl') { $Item.SetAccessControl($Acl); return }
    [IO.FileSystemAclExtensions]::SetAccessControl($Item, $Acl)
}

function Protect-CodexGraftBridge {
    param([Parameter(Mandatory)][string]$BridgeRoot)
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
    foreach ($item in @((Get-Item -LiteralPath $BridgeRoot)) + @(Get-ChildItem -LiteralPath $BridgeRoot -Force -Recurse)) {
        $acl = Get-CodexGraftAcl -Item $item
        $acl.SetAccessRuleProtection($true, $false)
        foreach ($principal in @($identity, (New-Object Security.Principal.SecurityIdentifier('S-1-5-18')))) {
            $inheritance = if ($item.PSIsContainer) { [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit' } else { [Security.AccessControl.InheritanceFlags]::None }
            $rule = New-Object Security.AccessControl.FileSystemAccessRule($principal, [Security.AccessControl.FileSystemRights]::FullControl, $inheritance, [Security.AccessControl.PropagationFlags]::None, [Security.AccessControl.AccessControlType]::Allow)
            [void]$acl.AddAccessRule($rule)
        }
        Set-CodexGraftAcl -Item $item -Acl $acl
    }
}

function Get-CodexGraftFileSha256 {
    param([Parameter(Mandatory)][string]$Path)
    $algorithm = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($algorithm.ComputeHash([IO.File]::ReadAllBytes($Path)))).Replace('-', '').ToLowerInvariant() }
    finally { $algorithm.Dispose() }
}

function New-CodexGraftBridgeMarker {
    param([Parameter(Mandatory)][string[]]$Sha256)
    $hashes = @($Sha256 | ForEach-Object { $_.ToLowerInvariant() } | Select-Object -Unique)
    if ($hashes.Count -lt 1 -or $hashes.Count -gt 2 -or @($hashes | Where-Object { $_ -notmatch '^[0-9a-f]{64}$' }).Count) { throw 'Bridge marker hashes are invalid' }
    return "codex-graft-bridge:v2`n" + (($hashes | ForEach-Object { "sha256=$_" }) -join "`n") + "`n"
}

function Get-CodexGraftBridgeMarkerHashes {
    param([Parameter(Mandatory)][string]$Marker, [string[]]$LegacyLauncherSha256 = @())
    $text = [IO.File]::ReadAllText($Marker)
    if ($text -eq "codex-graft-bridge:v1`n") {
        $legacy = @($LegacyLauncherSha256 | ForEach-Object { $_.ToLowerInvariant() } | Select-Object -Unique)
        if ($legacy.Count -lt 1 -or @($legacy | Where-Object { $_ -notmatch '^[0-9a-f]{64}$' }).Count) { return @() }
        return $legacy
    }
    if ($text.Contains("`r")) { return @() }
    $lines = @($text.Split("`n"))
    if ($lines.Count -lt 3 -or $lines.Count -gt 4 -or $lines[0] -ne 'codex-graft-bridge:v2' -or $lines[-1] -ne '') { return @() }
    $hashes = @($lines[1..($lines.Count - 2)] | ForEach-Object { if ($_ -match '^sha256=([0-9a-f]{64})$') { $Matches[1] } else { return } })
    if ($hashes.Count -ne ($lines.Count - 2) -or @($hashes | Select-Object -Unique).Count -ne $hashes.Count) { return @() }
    return $hashes
}

function Test-CodexGraftBridgeOwnership {
    param([Parameter(Mandatory)][string]$BridgeRoot, [string]$SourceLauncher, [string[]]$LegacyLauncherSha256 = @())
    $marker = Join-Path $BridgeRoot '.codex-graft-bridge-v1'; $launcher = Join-Path $BridgeRoot 'Start-CodexGraftMcp.ps1'
    if (-not (Test-Path -LiteralPath $marker) -or -not (Test-Path -LiteralPath $launcher)) { return $false }
    $launcherHash = Get-CodexGraftFileSha256 -Path $launcher
    $markerHashes = @(Get-CodexGraftBridgeMarkerHashes -Marker $marker -LegacyLauncherSha256 $LegacyLauncherSha256)
    if ($launcherHash -notin $markerHashes) { return $false }
    if ($SourceLauncher -and $launcherHash -ne (Get-CodexGraftFileSha256 -Path $SourceLauncher)) { return $false }
    $allowed = @([Security.Principal.WindowsIdentity]::GetCurrent().User.Value, 'S-1-5-18')
    foreach ($item in @((Get-Item -LiteralPath $BridgeRoot)) + @(Get-ChildItem -LiteralPath $BridgeRoot -Force -Recurse)) { if ($item.Name -notin @('.codex-graft-bridge-v1', 'Start-CodexGraftMcp.ps1', (Split-Path -Leaf $BridgeRoot))) { return $false }; if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { return $false }; $acl=Get-CodexGraftAcl -Item $item; $aces=@($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])); $expectedInheritance = if ($item.PSIsContainer) { [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit' } else { [Security.AccessControl.InheritanceFlags]::None }; if (-not $acl.AreAccessRulesProtected -or $aces.Count -ne 2 -or @($aces | Where-Object { $_.IsInherited -or $_.AccessControlType -ne 'Allow' -or $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -notin $allowed -or (($_.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -ne [Security.AccessControl.FileSystemRights]::FullControl) -or $_.InheritanceFlags -ne $expectedInheritance -or $_.PropagationFlags -ne [Security.AccessControl.PropagationFlags]::None }).Count) { return $false } }
    return $true
}

Export-ModuleMember -Function Resolve-CodexGraftLocalPath,Test-CodexGraftTestPath,ConvertTo-CodexGraftTomlString,New-CodexGraftBlock,Invoke-CodexGraftTomlValidation,Get-CodexGraftConfigState,Set-CodexGraftAtomicText,Install-CodexGraftAtomicFile,Protect-CodexGraftBridge,Get-CodexGraftFileSha256,New-CodexGraftBridgeMarker,Test-CodexGraftBridgeOwnership
