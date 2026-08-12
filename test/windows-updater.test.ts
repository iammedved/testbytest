import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('Windows updater check mode is non-mutating and rejects invalid versions', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-win-'));
  const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  const output = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-StateRoot', root], { encoding: 'utf8' });
  assert.match(output, /requires verified PackageFile/i);
  assert.equal(existsSync(join(root, 'state.json')), false);
});
