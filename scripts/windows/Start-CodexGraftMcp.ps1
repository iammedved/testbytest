[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string]$RepositoryRoot,
    [Parameter(Mandatory)]
    [string]$CacheRoot,
    [switch]$Check,
    [string]$TestPluginCacheRoot,
    [switch]$AllowTestPaths
)

$ErrorActionPreference = 'Stop'

function Test-ReparsePoint {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Label)
    if (-not (Test-Path -LiteralPath $Path)) { throw "$Label does not exist: $Path" }
    $attributes = [IO.File]::GetAttributes($Path)
    if (($attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "$Label is a reparse point: $Path" }
}

function Resolve-ClosedPath {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Label, [switch]$MustExist)
    if ([string]::IsNullOrWhiteSpace($Path) -or $Path -match '[\x00-\x1f]') { throw "$Label contains a control character or is empty" }
    if ($Path.StartsWith('\\') -or $Path.StartsWith('\\?\') -or $Path.StartsWith('\\.\')) { throw "$Label must not be a UNC or device path" }
    if (-not [IO.Path]::IsPathRooted($Path)) { throw "$Label must be an absolute local path" }
    $full = [IO.Path]::GetFullPath($Path)
    if ($full -notmatch '^[A-Za-z]:\\') { throw "$Label must be an absolute local path" }
    if ($MustExist) { Test-ReparsePoint -Path $full -Label $Label }
    return $full.TrimEnd('\')
}

function Test-ContainedPath {
    param([Parameter(Mandatory)][string]$Child, [Parameter(Mandatory)][string]$Parent, [Parameter(Mandatory)][string]$Label)
    $prefix = $Parent.TrimEnd('\') + '\'
    if (-not $Child.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { throw "$Label escapes its containing directory" }
}

function Get-PluginCandidate {
    param([Parameter(Mandatory)][string]$PluginRoot)
    $candidates = @()
    foreach ($item in @(Get-ChildItem -LiteralPath $PluginRoot -Directory -Force)) {
        Test-ReparsePoint -Path $item.FullName -Label 'Plugin candidate'
        if ($item.Name -notmatch '^\d+\.\d+\.\d+$') { continue }
        try { $version = [Version]$item.Name } catch { continue }
        $manifest = Join-Path $item.FullName 'package.json'
        $cli = Join-Path $item.FullName 'dist\cli.js'
        try {
            Test-ReparsePoint -Path $manifest -Label 'Plugin manifest'
            Test-ReparsePoint -Path $cli -Label 'Plugin CLI'
            $manifestValue = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
            if ($manifestValue.name -ne '@iammedved/codex-graft' -or $manifestValue.version -ne $item.Name) { continue }
            $candidatePath = [IO.Path]::GetFullPath($item.FullName)
            $cliPath = [IO.Path]::GetFullPath($cli)
            Test-ContainedPath -Child $candidatePath -Parent $PluginRoot -Label 'Plugin candidate'
            Test-ContainedPath -Child $cliPath -Parent $candidatePath -Label 'Plugin CLI'
            $candidates += [PSCustomObject]@{ Version = $version; VersionText = $item.Name; CliPath = $cliPath }
        }
        catch { continue }
    }
    if ($candidates.Count -eq 0) { throw 'No valid codex-graft plugin candidate was found' }
    return @($candidates | Sort-Object Version -Descending | Select-Object -First 1)[0]
}

$repository = Resolve-ClosedPath -Path $RepositoryRoot -Label 'Repository root' -MustExist
$cache = Resolve-ClosedPath -Path $CacheRoot -Label 'Cache root' -MustExist
$defaultPluginRoot = Join-Path $env:USERPROFILE '.codex\plugins\cache\codex-graft-community'
$pluginRootInput = if ($PSBoundParameters.ContainsKey('TestPluginCacheRoot')) { $TestPluginCacheRoot } else { $defaultPluginRoot }
if ($PSBoundParameters.ContainsKey('TestPluginCacheRoot') -and -not $AllowTestPaths) { throw 'Test plugin cache requires -AllowTestPaths' }
$pluginRoot = Resolve-ClosedPath -Path $pluginRootInput -Label 'Plugin cache root' -MustExist
if ($PSBoundParameters.ContainsKey('TestPluginCacheRoot')) {
    $tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
    Test-ContainedPath -Child $pluginRoot -Parent $tempRoot -Label 'Test plugin cache root'
}
$candidate = Get-PluginCandidate -PluginRoot $pluginRoot

if ($Check) {
    [ordered]@{ action = 'check'; repositoryRoot = $repository; cacheRoot = $cache; pluginVersion = $candidate.VersionText; cliPath = $candidate.CliPath; ready = $true } | ConvertTo-Json -Compress
    exit 0
}

$node = Get-Command node.exe -CommandType Application -ErrorAction Stop
$env:CODEX_GRAFT_CACHE_ROOT = $cache
& $node.Source @($candidate.CliPath, 'mcp', $repository)
exit $LASTEXITCODE
