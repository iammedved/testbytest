[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][string]$RepositoryRoot,
    [string]$CacheRoot = 'D:\CodexGraft\graphs',
    [string]$BridgeRoot = 'D:\CodexGraft\bridge',
    [switch]$Apply,
    [switch]$Rollback,
    [switch]$AllowTestPaths,
    [switch]$AtomicFailureForTest,
    [switch]$AtomicLauncherFailureForTest,
    [string]$TestUserProfile
)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'CodexGraft.Project.psm1') -Force
$repository = Resolve-CodexGraftLocalPath -Path $RepositoryRoot -Label 'Repository root' -MustExist -Directory
$cache = Resolve-CodexGraftLocalPath -Path $CacheRoot -Label 'Cache root' -MustExist -Directory
$bridge = Resolve-CodexGraftLocalPath -Path $BridgeRoot -Label 'Bridge root'
if ((Test-CodexGraftTestPath $repository) -or (Test-CodexGraftTestPath $cache) -or (Test-CodexGraftTestPath $bridge)) { if (-not $AllowTestPaths) { throw 'OS-temp paths require -AllowTestPaths' } }
if (($AtomicFailureForTest -or $AtomicLauncherFailureForTest -or $TestUserProfile) -and -not $AllowTestPaths) { throw 'Test seams require -AllowTestPaths' }
if ($TestUserProfile) { $testProfile = Resolve-CodexGraftLocalPath -Path $TestUserProfile -Label 'Test user profile'; if (-not (Test-CodexGraftTestPath $testProfile)) { throw 'Test user profile must stay in OS temp' } } else { $testProfile = [Environment]::GetFolderPath('UserProfile') }
$config = Join-Path $repository '.codex\config.toml'
$backup = "$config.codex-graft.bak"
$launcher = Join-Path $bridge 'Start-CodexGraftMcp.ps1'
$sourceLauncher = Join-Path $PSScriptRoot 'Start-CodexGraftMcp.ps1'
if (-not (Test-Path -LiteralPath $sourceLauncher)) { throw 'Launcher source is missing' }
$codexDirectory = Join-Path $repository '.codex'
if (Test-Path -LiteralPath $codexDirectory) { [void](Resolve-CodexGraftLocalPath -Path $codexDirectory -Label 'Repository .codex directory' -MustExist -Directory) }
if (Test-Path -LiteralPath $config) { [void](Resolve-CodexGraftLocalPath -Path $config -Label 'Project config' -MustExist) }
if (Test-Path -LiteralPath $backup) { [void](Resolve-CodexGraftLocalPath -Path $backup -Label 'Project config backup' -MustExist) }
$oldBytes = if (Test-Path -LiteralPath $config) { [IO.File]::ReadAllBytes($config) } else { @() }
$hasBom = $oldBytes.Length -ge 3 -and $oldBytes[0] -eq 0xef -and $oldBytes[1] -eq 0xbb -and $oldBytes[2] -eq 0xbf
$backupBytes = if (Test-Path -LiteralPath $backup) { [IO.File]::ReadAllBytes($backup) } else { @() }
$rollbackHasBom = $backupBytes.Length -ge 3 -and $backupBytes[0] -eq 0xef -and $backupBytes[1] -eq 0xbb -and $backupBytes[2] -eq 0xbf
$old = if (Test-Path -LiteralPath $config) { [IO.File]::ReadAllText($config) } else { '' }
$state = if ($Rollback) { $null } else { Get-CodexGraftConfigState -Text $old -RepositoryRoot $repository -CacheRoot $cache -LauncherPath $launcher -BridgeRoot $bridge -UserProfile $testProfile }
$block = New-CodexGraftBlock -LauncherPath $launcher -RepositoryRoot $repository -CacheRoot $cache -BridgeRoot $bridge
$new = if ($Rollback) { if (-not (Test-Path -LiteralPath $backup)) { throw 'Rollback backup does not exist' }; [IO.File]::ReadAllText($backup) } elseif ($state.HasOwnedBlock -or $state.Legacy) { $old.Substring(0, $state.Start) + $block.TrimEnd("`r", "`n") + $old.Substring($state.End) } elseif ($old) { $old + $(if ($old.EndsWith("`n")) { "`r`n" } else { "`r`n`r`n" }) + $block } else { $block }
Invoke-CodexGraftTomlValidation -Text $new
$matches = (Test-Path -LiteralPath $config) -and ($old -eq $new)
$bridgeInstalled = (Test-Path -LiteralPath $bridge) -and (Test-CodexGraftBridgeOwnership -BridgeRoot $bridge -SourceLauncher $sourceLauncher)
if ((Test-Path -LiteralPath $bridge) -and -not $bridgeInstalled) { throw 'Bridge is unowned: ownership or ACL verification failed' }
$action = if ($Rollback) { 'rollback' } elseif ($Apply) { if ($WhatIfPreference) { 'whatif' } else { 'apply' } } else { 'check' }
$shouldApply = $false
if ($Apply -and -not $WhatIfPreference) { $shouldApply = $PSCmdlet.ShouldProcess($config, $(if ($Rollback) { 'Restore codex-graft TOML backup' } else { 'Install codex-graft project bridge' })) }
if ($shouldApply) {
    if ($Rollback) {
        $codexDirectory = [IO.Path]::GetFullPath((Join-Path $repository '.codex')).TrimEnd('\') + '\'
        if (-not ([IO.Path]::GetFullPath($backup).StartsWith($codexDirectory, [StringComparison]::OrdinalIgnoreCase))) { throw 'Rollback backup escapes repository .codex directory' }
        Set-CodexGraftAtomicText -Path $config -Text $new -Bom:$rollbackHasBom
        if ([IO.File]::ReadAllText($config) -ne $new) { throw 'Rollback re-read verification failed' }
    } else {
    if (Test-Path -LiteralPath $bridge) { [void](Resolve-CodexGraftLocalPath -Path $bridge -Label 'Bridge root' -MustExist -Directory) }
    if ((Test-Path -LiteralPath $bridge) -and -not $bridgeInstalled) {
        $children = @(Get-ChildItem -LiteralPath $bridge -Force)
        if ($children.Count -gt 0) { throw 'Bridge root is non-empty and unowned' }
    }
    if (-not (Test-Path -LiteralPath $bridge)) { [IO.Directory]::CreateDirectory($bridge) | Out-Null }
    Install-CodexGraftAtomicFile -Source $sourceLauncher -Destination $launcher -FailBeforeMove:$AtomicLauncherFailureForTest
    Set-CodexGraftAtomicText -Path (Join-Path $bridge '.codex-graft-bridge-v1') -Text "codex-graft-bridge:v1`n"
    Protect-CodexGraftBridge -BridgeRoot $bridge
    if (-not (Test-CodexGraftBridgeOwnership -BridgeRoot $bridge -SourceLauncher $sourceLauncher)) { throw 'Bridge ownership or ACL verification failed' }
    if ($state.Legacy) { if ((Test-Path -LiteralPath $backup) -and ([IO.File]::ReadAllText($backup) -ne $old)) { throw 'Existing backup differs from legacy config' }; if (-not (Test-Path -LiteralPath $backup)) { Set-CodexGraftAtomicText -Path $backup -Text $old -Bom:$hasBom } }
    Set-CodexGraftAtomicText -Path $config -Text $new -Bom:$hasBom -FailBeforeMove:$AtomicFailureForTest
    $bridgeInstalled = Test-CodexGraftBridgeOwnership -BridgeRoot $bridge -SourceLauncher $sourceLauncher; $matches = ([IO.File]::ReadAllText($config) -eq $new)
    if (-not $bridgeInstalled -or -not $matches) { throw 'Post-write re-read verification failed' }
    }
}
[ordered]@{ action = $action; repositoryRoot = $repository; cacheRoot = $cache; bridgeRoot = $bridge; bridgeInstalled = [bool]$bridgeInstalled; configMatches = [bool]$matches; selectedPluginVersion = $null; restartRequired = [bool]($Apply -and -not $WhatIfPreference); backupPath = $(if ($state -and $state.Legacy) { $backup } else { $null }) } | ConvertTo-Json -Compress
