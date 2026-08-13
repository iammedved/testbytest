[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [switch]$Apply,
  [string]$CacheRoot = 'D:\CodexGraft\graphs',
  [ValidateSet('User', 'Process')][string]$EnvironmentTarget = 'User'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1') -Force

function Resolve-LocalCacheRoot([string]$Value) {
  if ([string]::IsNullOrWhiteSpace($Value) -or $Value -ne $Value.Trim() -or $Value.IndexOf([char]0) -ge 0) {
    throw 'cache root must be a non-empty absolute local path'
  }
  if ($Value -match '^[A-Za-z][A-Za-z0-9+.-]*:' -and $Value -notmatch '^[A-Za-z]:[\\/]') {
    throw 'cache root URI values are not allowed'
  }
  if ($Value -match '^(\\\\|//|\\\\[?.]\\)') { throw 'cache root UNC and device paths are not allowed' }
  if ($Value -notmatch '^[A-Za-z]:[\\/]') { throw 'cache root must be an absolute local path with a drive letter' }
  $full = [IO.Path]::GetFullPath($Value)
  $current = $full
  while ($true) {
    if (Test-Path -LiteralPath $current) {
      $item = Get-Item -LiteralPath $current -Force
      if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'cache root ancestry contains a reparse point or junction' }
      if (-not $item.PSIsContainer) { throw 'cache root ancestry must contain directories only' }
    }
    $parent = [IO.Directory]::GetParent($current)
    if ($null -eq $parent) { break }
    $current = $parent.FullName
  }
  return $full
}

function Get-CacheAclStatus([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
    return [pscustomobject]@{ exists = $false; protected = $false; currentUserAllowed = $false; unexpectedAllow = @() }
  }
  $currentSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $acl = Get-Acl -LiteralPath $Path
  $allowed = @($acl.Access |
    Where-Object AccessControlType -eq ([Security.AccessControl.AccessControlType]::Allow) |
    ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } |
    Sort-Object -Unique)
  $unexpected = @($allowed | Where-Object { $_ -ne $currentSid -and $_ -ne 'S-1-5-18' })
  return [pscustomobject]@{
    exists = $true
    protected = [bool]$acl.AreAccessRulesProtected
    currentUserAllowed = [bool]($allowed -contains $currentSid)
    unexpectedAllow = $unexpected
  }
}

function Assert-CacheTreePrivate([string]$Root, [string]$Marker) {
  if ([IO.File]::ReadAllText($Marker) -ne "codex-graft-cache-v1`n") { throw 'cache ownership marker is invalid' }
  $pending = New-Object 'Collections.Generic.Stack[string]'
  $pending.Push($Root)
  while ($pending.Count -gt 0) {
    $current = $pending.Pop()
    foreach ($item in @(Get-ChildItem -LiteralPath $current -Force)) {
      if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'cache tree contains a reparse point or junction' }
      $acl = Get-Acl -LiteralPath $item.FullName
      $currentSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
      $allowed = @($acl.Access | Where-Object AccessControlType -eq ([Security.AccessControl.AccessControlType]::Allow) | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } | Sort-Object -Unique)
      if (-not ($allowed -contains $currentSid) -or @($allowed | Where-Object { $_ -ne $currentSid -and $_ -ne 'S-1-5-18' }).Count -ne 0) {
        throw 'cache tree ACL verification failed'
      }
      if ($item.PSIsContainer) { $pending.Push($item.FullName) }
    }
  }
}

$root = Resolve-LocalCacheRoot $CacheRoot
$target = [EnvironmentVariableTarget]::$EnvironmentTarget
$markerName = '.codex-graft-cache-v1'
$marker = Join-Path $root $markerName

if (-not $Apply -or $WhatIfPreference) {
  $status = Get-CacheAclStatus $root
  [pscustomobject]@{
    action = 'check'
    cacheRoot = $root
    exists = $status.exists
    aclProtected = $status.protected
    currentUserAllowed = $status.currentUserAllowed
    environmentTarget = $EnvironmentTarget
    environmentValue = [Environment]::GetEnvironmentVariable('CODEX_GRAFT_CACHE_ROOT', $target)
  } | ConvertTo-Json -Compress
  exit 0
}

if ($PSCmdlet.ShouldProcess($root, 'Create private CodexGraft graph cache and set CODEX_GRAFT_CACHE_ROOT')) {
  $alreadyOwned = $false
  if (Test-Path -LiteralPath $root -PathType Container) {
    $entries = @(Get-ChildItem -LiteralPath $root -Force)
    if ($entries.Count -gt 0) {
      $before = Get-CacheAclStatus $root
      if (-not (Test-Path -LiteralPath $marker -PathType Leaf) -or -not $before.protected -or -not $before.currentUserAllowed -or $before.unexpectedAllow.Count -ne 0) {
        throw 'non-empty cache root is not owned by CodexGraft; choose an empty directory or rebuild deliberately'
      }
      Assert-CacheTreePrivate $root $marker
      $alreadyOwned = $true
    }
  }
  [void](New-Item -ItemType Directory -Force -Path $root)
  if (-not $alreadyOwned) {
    $currentSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $systemSid = New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetOwner($currentSid)
    $acl.SetAccessRuleProtection($true, $false)
    $inheritance = [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
    foreach ($identity in @($currentSid, $systemSid)) {
      $rule = New-Object Security.AccessControl.FileSystemAccessRule(
        $identity,
        [Security.AccessControl.FileSystemRights]::FullControl,
        $inheritance,
        [Security.AccessControl.PropagationFlags]::None,
        [Security.AccessControl.AccessControlType]::Allow
      )
      [void]$acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $root -AclObject $acl
  }
  $status = Get-CacheAclStatus $root
  if (-not $status.protected -or -not $status.currentUserAllowed -or $status.unexpectedAllow.Count -ne 0) {
    throw 'cache ACL verification failed'
  }
  if (-not (Test-Path -LiteralPath $marker -PathType Leaf)) {
    [IO.File]::WriteAllText($marker, "codex-graft-cache-v1`n", (New-Object Text.UTF8Encoding($false)))
  }
  [Environment]::SetEnvironmentVariable('CODEX_GRAFT_CACHE_ROOT', $root, $target)
  [pscustomobject]@{
    action = 'configured'
    cacheRoot = $root
    aclProtected = $status.protected
    currentUserAllowed = $status.currentUserAllowed
    environmentTarget = $EnvironmentTarget
    environmentValue = [Environment]::GetEnvironmentVariable('CODEX_GRAFT_CACHE_ROOT', $target)
  } | ConvertTo-Json -Compress
}
