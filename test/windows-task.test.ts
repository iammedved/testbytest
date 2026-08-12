import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

test('scheduled task XML is check-only and least-privilege', () => {
  const script = join(process.cwd(), 'scripts', 'windows', 'Register-CodexGraftUpdater.ps1');
  const xml = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-OutputXml'], { encoding: 'utf8' });
  assert.match(xml, /InteractiveToken/); assert.match(xml, /PT72H/); assert.doesNotMatch(xml, /-Apply|Password|HighestAvailable|S4U/);
});
