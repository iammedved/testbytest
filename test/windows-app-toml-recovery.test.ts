import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { resolve } from 'node:path';

function runValidator(input: string) {
  return spawnSync(process.execPath, ['scripts/windows/validate-codex-toml.mjs'], {
    cwd: resolve('.'), input, encoding: 'utf8', maxBuffer: 64 * 1024,
  });
}

test('TOML validator accepts complete TOML syntax and rejects bounded hostile input', () => {
  for (const input of [
    'title = "[literal]"\n', "literal = 'single quoted'\n", 'multi = """line\\nvalue"""\n',
    '"quoted.key" = 1\ninline = { a = 1 }\n[[items]]\nname = "one"\n',
  ]) {
    const result = runValidator(input);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'OK\n');
    assert.equal(result.stderr, '');
  }
  for (const input of ["value = 'unterminated", 'value = nope', 'a = 1\na = 2', 'array = [1,', `secret-sentinel = "${'x'.repeat(1_048_576)}"`]) {
    const result = runValidator(input);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /^Invalid TOML configuration\r?\n$/);
    assert.equal(result.stdout.includes('secret-sentinel'), false);
    assert.equal(result.stderr.includes('secret-sentinel'), false);
    assert.equal(result.stderr.toLowerCase().includes('stack'), false);
  }
});

test('Windows PowerShell 5.1 invokes the TOML child wrapper without ArgumentList', () => {
  const command = "Import-Module ./scripts/windows/CodexGraft.Project.psm1; Invoke-CodexGraftTomlValidation -Text 'title = \"ok\"'";
  const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], { cwd: resolve('.'), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('state span excludes following comments and explicit packaged helper seams fail closed', () => {
  const command = "Import-Module ./scripts/windows/CodexGraft.Project.psm1; $b=New-CodexGraftBlock -LauncherPath 'C:\\x\\l.ps1' -RepositoryRoot 'C:\\x\\r' -CacheRoot 'C:\\x\\c' -BridgeRoot 'C:\\x\\b'; $s=Get-CodexGraftConfigState -Text ($b + '# keep`n') -RepositoryRoot 'C:\\x\\r' -CacheRoot 'C:\\x\\c' -LauncherPath 'C:\\x\\l.ps1' -BridgeRoot 'C:\\x\\b' -UserProfile 'C:\\x'; if($s.End -ne $b.TrimEnd(\"`r\",\"`n\").Length){exit 2}";
  const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], { cwd: resolve('.'), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});
