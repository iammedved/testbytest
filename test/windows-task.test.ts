import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { mkdtempSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

test('scheduled task XML is check-only and least-privilege', () => {
  const script = join(process.cwd(), 'scripts', 'windows', 'Register-CodexGraftUpdater.ps1');
  const xml = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-OutputXml'], { encoding: 'utf8' });
  assert.match(xml, /InteractiveToken/); assert.match(xml, /PT72H/); assert.doesNotMatch(xml, /-Apply|Password|HighestAvailable|S4U/);
});

test('scheduled task XML has an absolute updater action and no implicit apply', () => {
  const script = join(process.cwd(), 'scripts', 'windows', 'Register-CodexGraftUpdater.ps1');
  const xml = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-OutputXml'], { encoding: 'utf8' });
  assert.match(xml, /<UserId>[^<]+<\/UserId>/); assert.match(xml, /<RunLevel>LeastPrivilege<\/RunLevel>/);
  assert.match(xml, /<ExecutionTimeLimit>PT30M<\/ExecutionTimeLimit>/); assert.match(xml, /<WorkingDirectory>[A-Z]:\\/i);
  assert.doesNotMatch(xml, /-Apply|Password|HighestAvailable|S4U/);
});

test('task test store is idempotent and foreign collisions fail closed', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-task-'));
  const register = join(process.cwd(), 'scripts', 'windows', 'Register-CodexGraftUpdater.ps1');
  const unregister = join(process.cwd(), 'scripts', 'windows', 'Unregister-CodexGraftUpdater.ps1');
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', register, '-Apply', '-TestTaskStore', root];
  execFileSync('powershell.exe', args, { encoding: 'utf8' });
  const task = join(root, 'CodexGraft-Check.xml');
  assert.equal(existsSync(task), true);
  const first = execFileSync('powershell.exe', args, { encoding: 'utf8' });
  assert.match(first, /unchanged|registered/i);
  writeFileSync(task, '<Task><RegistrationInfo><Author>foreign</Author><URI>\\CodexGraft\\CodexGraft-Check</URI></RegistrationInfo></Task>');
  assert.throws(() => execFileSync('powershell.exe', args, { encoding: 'utf8' }), /foreign|owned/i);
  assert.throws(() => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', unregister, '-Apply', '-TestTaskStore', root], { encoding: 'utf8' }), /foreign|owned/i);
});

test('TaskXmlPath never turns check mode into a write', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-task-xml-'));
  const output = join(root, 'task.xml');
  const register = join(process.cwd(), 'scripts', 'windows', 'Register-CodexGraftUpdater.ps1');
  const xml = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', register, '-TaskXmlPath', output], { encoding: 'utf8' });
  assert.match(xml, /<Task/); assert.equal(existsSync(output), false);
});

test('near-match elevated and other-user task XML is rejected by register and unregister', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-task-owner-'));
  const register = join(process.cwd(), 'scripts', 'windows', 'Register-CodexGraftUpdater.ps1');
  const unregister = join(process.cwd(), 'scripts', 'windows', 'Unregister-CodexGraftUpdater.ps1');
  const apply = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', register, '-Apply', '-TestTaskStore', root];
  execFileSync('powershell.exe', apply, { encoding: 'utf8' });
  const file = join(root, 'CodexGraft-Check.xml'); const canonical = readFileSync(file, 'utf16le');
  for (const unsafe of [canonical.replace('LeastPrivilege', 'HighestAvailable'), canonical.replace(/<UserId>[^<]+<\/UserId>/, '<UserId>S-1-5-18</UserId>')]) {
    writeFileSync(file, unsafe, 'utf16le');
    assert.throws(() => execFileSync('powershell.exe', apply, { encoding: 'utf8' }), /owned/i);
    assert.throws(() => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', unregister, '-Apply', '-TestTaskStore', root], { encoding: 'utf8' }), /owned/i);
  }
});

test('production scheduler reads canonical XML through Export-ScheduledTask', () => {
  for (const name of ['Register-CodexGraftUpdater.ps1', 'Unregister-CodexGraftUpdater.ps1']) {
    const source = readFileSync(join(process.cwd(), 'scripts', 'windows', name), 'utf8');
    assert.match(source, /Export-ScheduledTask/); assert.doesNotMatch(source, /existing\.Xml/);
  }
});
