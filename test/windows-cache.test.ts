import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const windowsOnly = { skip: process.platform !== 'win32' };
const script = join(process.cwd(), 'scripts', 'windows', 'Configure-CodexGraftCache.ps1');
const powershell = (args: string[], env = process.env): string => execFileSync(
  'powershell.exe',
  ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...args],
  { encoding: 'utf8', env },
);

test('Windows cache setup is check-only without -Apply', windowsOnly, () => {
  const root = join(mkdtempSync(join(tmpdir(), 'codex-graft-cache-check-')), 'graphs');
  const result = JSON.parse(powershell(['-CacheRoot', root, '-EnvironmentTarget', 'Process']));
  assert.equal(result.action, 'check');
  assert.equal(result.cacheRoot, root);
  assert.equal(existsSync(root), false);
});

test('Windows cache setup applies and verifies a protected current-user ACL', windowsOnly, () => {
  const root = join(mkdtempSync(join(tmpdir(), 'codex-graft-cache-apply-')), 'graphs');
  const result = JSON.parse(powershell(['-Apply', '-CacheRoot', root, '-EnvironmentTarget', 'Process']));
  assert.equal(result.action, 'configured');
  assert.equal(result.cacheRoot, root);
  assert.equal(result.aclProtected, true);
  assert.equal(result.environmentValue, root);
  assert.equal(existsSync(root), true);

  const inspection = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-Command', [
    'Import-Module (Join-Path $PSHOME "Modules\\Microsoft.PowerShell.Security\\Microsoft.PowerShell.Security.psd1") -Force',
    '$acl = Get-Acl -LiteralPath $env:CODEX_GRAFT_TEST_CACHE_ROOT',
    '$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value',
    '$allowed = @($acl.Access | Where-Object AccessControlType -eq Allow | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } | Sort-Object -Unique)',
    '[pscustomobject]@{ protected = $acl.AreAccessRulesProtected; current = $sid; allowed = $allowed } | ConvertTo-Json -Compress',
  ].join('; ')], { encoding: 'utf8', env: { ...process.env, CODEX_GRAFT_TEST_CACHE_ROOT: root } }));
  assert.equal(inspection.protected, true);
  assert.ok(inspection.allowed.includes(inspection.current));
  assert.ok(inspection.allowed.every((sid: string) => sid === inspection.current || sid === 'S-1-5-18'));
});

test('Windows cache setup rejects relative and UNC destinations before writing', windowsOnly, () => {
  for (const root of ['relative\\graphs', '\\graphs', '/graphs', '\\\\server\\share\\graphs']) {
    assert.throws(() => powershell(['-Apply', '-CacheRoot', root, '-EnvironmentTarget', 'Process']), /absolute local|UNC|cache root/i);
  }
});

test('Windows cache setup rejects a junction in the destination ancestry before writing through it', windowsOnly, () => {
  const base = mkdtempSync(join(tmpdir(), 'codex-graft-cache-junction-'));
  const real = join(base, 'real');
  const linked = join(base, 'linked');
  mkdirSync(real);
  symlinkSync(real, linked, 'junction');
  assert.throws(() => powershell(['-Apply', '-CacheRoot', join(linked, 'graphs'), '-EnvironmentTarget', 'Process']), /reparse|junction|symbolic link/i);
  assert.equal(existsSync(join(real, 'graphs')), false);
});

test('Windows cache setup refuses a non-empty unowned root and is idempotent after sealing', windowsOnly, () => {
  const base = mkdtempSync(join(tmpdir(), 'codex-graft-cache-owned-'));
  const unowned = join(base, 'unowned');
  mkdirSync(unowned);
  writeFileSync(join(unowned, 'existing.txt'), 'existing');
  assert.throws(() => powershell(['-Apply', '-CacheRoot', unowned, '-EnvironmentTarget', 'Process']), /non-empty.*not owned/i);

  const owned = join(base, 'owned');
  powershell(['-Apply', '-CacheRoot', owned, '-EnvironmentTarget', 'Process']);
  writeFileSync(join(owned, 'graph.json'), '{}');
  const again = JSON.parse(powershell(['-Apply', '-CacheRoot', owned, '-EnvironmentTarget', 'Process']));
  assert.equal(again.action, 'configured');
});

test('Windows cache setup rejects a planted marker and permissive pre-existing descendants', windowsOnly, () => {
  const base = mkdtempSync(join(tmpdir(), 'codex-graft-cache-marker-'));
  const planted = join(base, 'planted');
  mkdirSync(planted);
  writeFileSync(join(planted, '.codex-graft-cache-v1'), 'codex-graft-cache-v1\n');
  writeFileSync(join(planted, 'graph.json'), '{}');
  assert.throws(() => powershell(['-Apply', '-CacheRoot', planted, '-EnvironmentTarget', 'Process']), /not owned|ACL verification/i);
});
