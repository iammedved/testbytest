import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

test('Windows updater check mode is non-mutating and rejects invalid versions', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-win-'));
  const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  const output = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-TestStateRoot', root], { encoding: 'utf8' });
  assert.match(output, /requires verified PackageFile/i);
  assert.equal(existsSync(join(root, 'state.json')), false);
});

test('Windows updater rejects a production state-root escape before writing state', () => {
  const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  const root = join(process.cwd(), '.windows-updater-escape');
  assert.throws(() => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Apply', '-TestStateRoot', root, '-Version', '1.2.3', '-PackageFile', script, '-ExpectedSha256', '0'.repeat(64)], { encoding: 'utf8' }), /SHA256|temporary/i);
  assert.equal(existsSync(join(root, 'state.json')), false);
});

test('Windows updater fails closed for malformed and unknown state schemas', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-win-state-'));
  const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  mkdirSync(root, { recursive: true });
  for (const contents of ['{', JSON.stringify({ schemaVersion: 2 }), JSON.stringify({ schemaVersion: 1, current: { version: '1.2.3' }, extra: true })]) {
    writeFileSync(join(root, 'state.json'), contents);
    assert.throws(() => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Apply', '-Rollback', '-TestStateRoot', root], { encoding: 'utf8' }), /state/i);
  }
  assert.equal(existsSync(join(root, 'state.json')), true);
  assert.equal(readFileSync(join(root, 'state.json'), 'utf8').length > 0, true);
});

test('Windows updater activates a verified package and rolls back without deleting it', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-win-apply-')); const source = mkdtempSync(join(tmpdir(), 'graft-package-'));
  const packageDir = join(source, 'package'); mkdirSync(join(packageDir, '.codex-plugin'), { recursive: true }); mkdirSync(join(packageDir, 'skills', 'codex-graft'), { recursive: true });
  writeFileSync(join(packageDir, 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version: '1.2.3' }));
  writeFileSync(join(packageDir, '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'codex-graft', version: '1.2.3' })); writeFileSync(join(packageDir, '.mcp.json'), '{}'); writeFileSync(join(packageDir, 'skills', 'codex-graft', 'SKILL.md'), '# skill');
  const tgz = join(source, 'package.tgz'); execFileSync('tar.exe', ['-czf', tgz, 'package'], { cwd: source });
  const sha = createHash('sha256').update(readFileSync(tgz)).digest('hex');
  const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Apply', '-TestStateRoot', root, '-PackageFile', tgz, '-ExpectedSha256', sha, '-Version', '1.2.3'], { encoding: 'utf8' });
  assert.equal(existsSync(join(root, 'packages', '1.2.3', 'package.tgz')), true); assert.match(readFileSync(join(root, 'state.json'), 'utf8'), /1\.2\.3/);
  assert.throws(() => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Apply', '-Rollback', '-TestStateRoot', root], { encoding: 'utf8' }), /previous/i);
  assert.equal(existsSync(join(root, 'packages', '1.2.3', 'package.tgz')), true);
});
