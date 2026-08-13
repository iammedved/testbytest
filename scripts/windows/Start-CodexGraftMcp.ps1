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

function Test-DirectoryPath {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Label)
    Test-NoReparseAncestors -Path $Path -Label $Label
    Test-ReparsePoint -Path $Path -Label $Label
    if (-not ([IO.File]::GetAttributes($Path) -band [IO.FileAttributes]::Directory)) { throw "$Label must be a directory: $Path" }
}

function Test-RegularFilePath {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Label)
    Test-ReparsePoint -Path $Path -Label $Label
    if ([IO.File]::GetAttributes($Path) -band [IO.FileAttributes]::Directory) { throw "$Label must be a regular file: $Path" }
}

function Test-NoReparseAncestors {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Label)
    $root = [IO.Path]::GetPathRoot($Path)
    $relative = $Path.Substring($root.Length).TrimStart('\')
    $current = $root
    foreach ($component in $relative.Split('\')) {
        if ([string]::IsNullOrWhiteSpace($component)) { continue }
        $current = Join-Path $current $component
        Test-ReparsePoint -Path $current -Label $Label
    }
}

function Resolve-ClosedPath {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Label, [switch]$MustBeDirectory)
    if ([string]::IsNullOrWhiteSpace($Path) -or $Path -match '[\x00-\x1f]') { throw "$Label contains a control character or is empty" }
    if ($Path.StartsWith('\\') -or $Path.StartsWith('\\?\') -or $Path.StartsWith('\\.\')) { throw "$Label must not be a UNC or device path" }
    if (-not [IO.Path]::IsPathRooted($Path)) { throw "$Label must be an absolute local path" }
    $full = [IO.Path]::GetFullPath($Path)
    if ($full -notmatch '^[A-Za-z]:\\') { throw "$Label must be an absolute local path" }
    if ($MustBeDirectory) { Test-DirectoryPath -Path $full -Label $Label }
    $root = [IO.Path]::GetPathRoot($full)
    if ($full.Length -gt $root.Length) { return $full.TrimEnd('\') }
    return $full
}

function Test-ContainedPath {
    param([Parameter(Mandatory)][string]$Child, [Parameter(Mandatory)][string]$Parent, [Parameter(Mandatory)][string]$Label)
    $prefix = $Parent.TrimEnd('\') + '\'
    if (-not $Child.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { throw "$Label escapes its containing directory" }
}

function Test-SafeDescendantFile {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Root, [Parameter(Mandatory)][string]$Label)
    Test-ContainedPath -Child $Path -Parent $Root -Label $Label
    $relative = $Path.Substring($Root.TrimEnd('\').Length).TrimStart('\')
    $current = $Root
    foreach ($component in $relative.Split('\')) {
        $current = Join-Path $current $component
        Test-ReparsePoint -Path $current -Label $Label
    }
    Test-RegularFilePath -Path $Path -Label $Label
}

function Get-PluginCandidate {
    param([Parameter(Mandatory)][string]$PluginRoot)
    $candidates = @()
    foreach ($item in @(Get-ChildItem -LiteralPath $PluginRoot -Directory -Force)) {
        Test-ReparsePoint -Path $item.FullName -Label 'Plugin candidate'
        if ($item.Name -notmatch '^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$') { continue }
        try { $version = [Version]$item.Name } catch { continue }
        $manifest = Join-Path $item.FullName 'package.json'
        $pluginManifest = Join-Path $item.FullName '.codex-plugin\plugin.json'
        $cli = Join-Path $item.FullName 'dist\cli.js'
        try {
            $candidatePath = [IO.Path]::GetFullPath($item.FullName)
            $cliPath = [IO.Path]::GetFullPath($cli)
            Test-ContainedPath -Child $candidatePath -Parent $PluginRoot -Label 'Plugin candidate'
            Test-SafeDescendantFile -Path $manifest -Root $candidatePath -Label 'Plugin manifest'
            Test-SafeDescendantFile -Path $pluginManifest -Root $candidatePath -Label 'Plugin plugin manifest'
            Test-SafeDescendantFile -Path $cliPath -Root $candidatePath -Label 'Plugin CLI'
            $manifestValue = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
            $pluginManifestValue = Get-Content -LiteralPath $pluginManifest -Raw | ConvertFrom-Json
            if ($manifestValue.name -ne '@iammedved/codex-graft' -or $manifestValue.version -ne $item.Name -or $pluginManifestValue.name -ne 'codex-graft' -or $pluginManifestValue.version -ne $item.Name) { continue }
            $candidates += [PSCustomObject]@{ Version = $version; VersionText = $item.Name; CliPath = $cliPath }
        }
        catch { continue }
    }
    if ($candidates.Count -eq 0) { throw 'No valid codex-graft plugin candidate was found' }
    return @($candidates | Sort-Object Version -Descending | Select-Object -First 1)[0]
}

$repository = Resolve-ClosedPath -Path $RepositoryRoot -Label 'Repository root' -MustBeDirectory
$cache = Resolve-ClosedPath -Path $CacheRoot -Label 'Cache root' -MustBeDirectory
$defaultPluginRoot = Join-Path $env:USERPROFILE '.codex\plugins\cache\codex-graft-community\codex-graft'
$pluginRootInput = if ($PSBoundParameters.ContainsKey('TestPluginCacheRoot')) { $TestPluginCacheRoot } else { $defaultPluginRoot }
if ($PSBoundParameters.ContainsKey('TestPluginCacheRoot') -and -not $AllowTestPaths) { throw 'Test plugin cache requires -AllowTestPaths' }
$pluginRoot = Resolve-ClosedPath -Path $pluginRootInput -Label 'Plugin cache root' -MustBeDirectory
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
