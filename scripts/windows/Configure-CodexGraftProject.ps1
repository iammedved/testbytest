[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][string]$RepositoryRoot,
    [string]$CacheRoot = 'D:\CodexGraft\graphs',
    [string]$BridgeRoot = 'D:\CodexGraft\bridge',
    [switch]$Apply,
    [switch]$AllowTestPaths
)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'CodexGraft.Project.psm1') -Force
$repository = Resolve-CodexGraftLocalPath -Path $RepositoryRoot -Label 'Repository root' -MustExist -Directory
$cache = Resolve-CodexGraftLocalPath -Path $CacheRoot -Label 'Cache root' -MustExist -Directory
$bridge = Resolve-CodexGraftLocalPath -Path $BridgeRoot -Label 'Bridge root'
if ((Test-CodexGraftTestPath $repository) -or (Test-CodexGraftTestPath $cache) -or (Test-CodexGraftTestPath $bridge)) { if (-not $AllowTestPaths) { throw 'OS-temp paths require -AllowTestPaths' } }
$config = Join-Path $repository '.codex\config.toml'
$launcher = Join-Path $bridge 'Start-CodexGraftMcp.ps1'
$sourceLauncher = Join-Path $PSScriptRoot 'Start-CodexGraftMcp.ps1'
if (-not (Test-Path -LiteralPath $sourceLauncher)) { throw 'Launcher source is missing' }
$old = if (Test-Path -LiteralPath $config) { [IO.File]::ReadAllText($config) } else { '' }
$state = Get-CodexGraftConfigState -Text $old
$block = New-CodexGraftBlock -LauncherPath $launcher -RepositoryRoot $repository -CacheRoot $cache
$new = if ($state.HasOwnedBlock -or $state.Legacy) { $old.Substring(0, $state.Start) + $block + $old.Substring($state.End).TrimStart("`r", "`n") } elseif ($old) { $old + $(if ($old.EndsWith("`n")) { "`r`n" } else { "`r`n`r`n" }) + $block } else { $block }
$matches = (Test-Path -LiteralPath $config) -and ($old -eq $new)
$bridgeInstalled = (Test-Path -LiteralPath $bridge) -and (Test-CodexGraftBridgeOwnership -BridgeRoot $bridge)
$action = if ($Apply) { if ($WhatIfPreference) { 'whatif' } else { 'apply' } } else { 'check' }
$shouldApply = $false
if ($Apply -and -not $WhatIfPreference) { $shouldApply = $PSCmdlet.ShouldProcess($config, 'Install codex-graft project bridge') }
if ($shouldApply) {
    if (Test-Path -LiteralPath $bridge) { [void](Resolve-CodexGraftLocalPath -Path $bridge -Label 'Bridge root' -MustExist -Directory) }
    if ((Test-Path -LiteralPath $bridge) -and -not $bridgeInstalled) {
        $children = @(Get-ChildItem -LiteralPath $bridge -Force)
        if ($children.Count -gt 0) { throw 'Bridge root is non-empty and unowned' }
    }
    if (-not (Test-Path -LiteralPath $bridge)) { [IO.Directory]::CreateDirectory($bridge) | Out-Null }
    Copy-Item -LiteralPath $sourceLauncher -Destination $launcher -Force
    Set-CodexGraftAtomicText -Path (Join-Path $bridge '.codex-graft-owner.json') -Text '{"schemaVersion":1,"owner":"codex-graft"}'
    Protect-CodexGraftBridge -BridgeRoot $bridge
    Set-CodexGraftAtomicText -Path $config -Text $new
    $bridgeInstalled = Test-CodexGraftBridgeOwnership -BridgeRoot $bridge; $matches = $true
}
[ordered]@{ action = $action; repositoryRoot = $repository; cacheRoot = $cache; bridgeRoot = $bridge; bridgeInstalled = [bool]$bridgeInstalled; configMatches = [bool]$matches; selectedPluginVersion = $null; restartRequired = [bool]($Apply -and -not $WhatIfPreference) } | ConvertTo-Json -Compress
