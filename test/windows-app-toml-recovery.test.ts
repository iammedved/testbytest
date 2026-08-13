import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const root = resolve('.');
const modulePath = join(root, 'scripts', 'windows', 'CodexGraft.Project.psm1');
const configurator = join(root, 'scripts', 'windows', 'Configure-CodexGraftProject.ps1');
const packagedValidator = join(root, 'scripts', 'windows', 'validate-codex-toml.mjs');
// Windows reports process creation in millisecond resolution.  250 ms admits
// scheduler jitter while rejecting a recycled PID whose identity moved by 1 s.
const processStartToleranceMs = 250;

function runValidator(input: string) {
  return spawnSync(process.execPath, ['scripts/windows/validate-codex-toml.mjs'], {
    cwd: root, input, encoding: 'utf8', maxBuffer: 64 * 1024,
  });
}

function psQuote(value: string): string { return `'${value.replace(/'/g, "''")}'`; }

function runPowerShell(shell: string, command: string) {
  return spawnSync(shell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], { cwd: root, encoding: 'utf8', timeout: 5_000 });
}

function invokeValidator(shell: string, validator: string, text: string, timeout = 200) {
  const command = `Import-Module ${psQuote(modulePath)} -Force; try { Invoke-CodexGraftTomlValidation -Text ${psQuote(text)} -ValidatorPath ${psQuote(validator)} -TimeoutMilliseconds ${timeout}; [Console]::Out.Write('NO_THROW') } catch { [Console]::Out.Write($_.Exception.Message) }`;
  return runPowerShell(shell, command);
}

function assertGenericFailure(shell: string, validator: string, text: string, timeout = 200): void {
  const started = Date.now();
  const result = invokeValidator(shell, validator, text, timeout);
  assert.equal(result.status, 0, `${shell}: ${result.stderr}`);
  assert.equal(result.stdout, 'Invalid TOML configuration', `${shell}: ${result.stderr}`);
  assert.equal(result.stdout.includes(text), false, `${shell} echoed input`);
  assert.ok(Date.now() - started < 4_000, `${shell} return was not bounded`);
}

function assertPidTerminated(pidPath: string, helperPath: string): void {
  assert.equal(existsSync(pidPath), true, 'helper must record its PID');
  const identity = JSON.parse(readFileSync(pidPath, 'utf8')) as { pid: number; startedAtMs: number };
  const command = `try{$p=Get-Process -Id ${identity.pid} -ErrorAction Stop;$actual=([DateTimeOffset]$p.StartTime).ToUniversalTime().ToUnixTimeMilliseconds();if([Math]::Abs($actual-${identity.startedAtMs}) -le ${processStartToleranceMs}){exit 1}}catch{exit 0}`;
  const result = runPowerShell('powershell.exe', command);
  assert.equal(result.status, 0, `helper identity ${identity.pid}/${identity.startedAtMs} survived wrapper cleanup`);
}

function currentProcessStartedAtMs(): number {
  const result = runPowerShell('powershell.exe', `$p=Get-Process -Id ${process.pid} -ErrorAction Stop;[Console]::Out.Write(([DateTimeOffset]$p.StartTime).ToUniversalTime().ToUnixTimeMilliseconds())`);
  assert.equal(result.status, 0, result.stderr);
  const startedAtMs = Number(result.stdout);
  assert.ok(Number.isSafeInteger(startedAtMs), `invalid current process creation time: ${result.stdout}`);
  return startedAtMs;
}

async function waitForFile(path: string): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (existsSync(path)) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(`timed out waiting for ${path}`);
}

function writeHelper(rootPath: string, name: string, body: string): string {
  const path = join(rootPath, name);
  writeFileSync(path, body, 'utf8');
  return path;
}

function tomlPath(path: string): string { return path.replace(/\\/g, '\\\\'); }
function tomlString(path: string): string { return JSON.stringify(path); }

function managedBlock(roots: { repository: string; cache: string; bridge: string }, eol: string): string {
  const launcher = join(roots.bridge, 'Start-CodexGraftMcp.ps1');
  return [
    '# codex-graft-project-bridge:v1', '[mcp_servers.codex-graft]', 'command = "powershell.exe"', 'args = [',
    '  "-NoProfile",', '  "-ExecutionPolicy",', '  "Bypass",', '  "-File",', `  ${tomlString(launcher)},`,
    '  "-RepositoryRoot",', `  ${tomlString(roots.repository)},`, '  "-CacheRoot",', `  ${tomlString(roots.cache)},`, ']',
    `cwd = ${tomlString(roots.bridge)}`, 'required = true', 'tool_timeout_sec = 30', '',
  ].join(eol);
}

function legacyBlock(roots: { repository: string; cache: string; bridge: string }, profile: string, eol: string): string {
  const parent = `${tomlPath(profile)}\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\codex-graft\\\\0.1.0`;
  return [
    '[mcp_servers.codex-graft]', 'command = "node"',
    `args = ["${parent}\\\\dist\\\\cli.js", "mcp", "${tomlPath(roots.repository)}"]`, `cwd = "${parent}"`,
    'required = true', 'tool_timeout_sec = 30', '', '[mcp_servers.codex-graft.env]',
    `CODEX_GRAFT_CACHE_ROOT = "${tomlPath(roots.cache)}"`, '',
  ].join(eol);
}

function runConfigurator(roots: { repository: string; cache: string; bridge: string }, args: string[], shell = 'powershell.exe') {
  const profile = join(roots.repository, '..', 'profile');
  const result = spawnSync(shell, [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', configurator, '-RepositoryRoot', roots.repository,
    '-CacheRoot', roots.cache, '-BridgeRoot', roots.bridge, '-AllowTestPaths', '-TestUserProfile', profile, ...args,
  ], { cwd: root, encoding: 'utf8', timeout: 15_000 });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result;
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
  for (const input of [
    '[mcp_servers.codex-graft]\ncommand = "node"\nFOREIGN = "x"',
    '[mcp_servers."codex-graft".env.foreign]\nvalue = "x"',
  ]) {
    const result = runValidator(input);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^Invalid TOML configuration\r?\n$/);
  }
});

test('Windows PowerShell 5.1 invokes the TOML child wrapper without ArgumentList', () => {
  const command = `Import-Module ${psQuote(modulePath)}; Invoke-CodexGraftTomlValidation -Text 'title = "ok"'`;
  const result = runPowerShell('powershell.exe', command);
  assert.equal(result.status, 0, result.stderr);
});

test('state span excludes following comments', () => {
  const command = `Import-Module ${psQuote(modulePath)}; $b=New-CodexGraftBlock -LauncherPath 'C:\\x\\l.ps1' -RepositoryRoot 'C:\\x\\r' -CacheRoot 'C:\\x\\c' -BridgeRoot 'C:\\x\\b'; $s=Get-CodexGraftConfigState -Text ($b + '# keep\`n') -RepositoryRoot 'C:\\x\\r' -CacheRoot 'C:\\x\\c' -LauncherPath 'C:\\x\\l.ps1' -BridgeRoot 'C:\\x\\b' -UserProfile 'C:\\x'; if($s.End -ne $b.TrimEnd("\`r","\`n").Length){exit 2}`;
  const result = runPowerShell('powershell.exe', command);
  assert.equal(result.status, 0, result.stderr);
});

test('apostrophe paths remain valid TOML through check apply idempotence and rollback in both hosts', () => {
  for (const shell of ['powershell.exe', 'pwsh.exe']) {
    const sandbox = mkdtempSync(join(tmpdir(), "codex-graft-toml-apostrophe-"));
    try {
      const roots = { repository: join(sandbox, "repo's"), cache: join(sandbox, "cache's"), bridge: join(sandbox, "bridge's") };
      const config = join(roots.repository, '.codex', 'config.toml');
      const profile = join(roots.repository, '..', 'profile');
      const original = Buffer.from(legacyBlock(roots, profile, '\n') + '# preserve these bytes\n', 'utf8');
      mkdirSync(join(roots.repository, '.codex'), { recursive: true });
      mkdirSync(roots.cache, { recursive: true });
      writeFileSync(config, original);
      assert.equal(JSON.parse(runConfigurator(roots, [], shell).stdout).action, 'check');
      runConfigurator(roots, ['-Apply'], shell);
      const first = readFileSync(config);
      assert.equal(first.includes(Buffer.from("repo's", 'utf8')), true);
      assert.deepEqual(first.subarray(first.length - '# preserve these bytes\n'.length), Buffer.from('# preserve these bytes\n'), `${shell} must preserve unrelated suffix bytes`);
      runConfigurator(roots, ['-Apply'], shell);
      assert.deepEqual(readFileSync(config), first, `${shell} apply must be idempotent`);
      runConfigurator(roots, ['-Rollback', '-Apply'], shell);
      assert.deepEqual(readFileSync(config), original, `${shell} rollback must restore exact bytes`);
    } finally { rmSync(sandbox, { recursive: true, force: true }); }
  }
});

test('PID cleanup evidence distinguishes a reused PID from the original helper identity', async () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'codex-graft-pid-identity-'));
  try {
    const pidPath = join(sandbox, 'pid.json');
    writeFileSync(pidPath, JSON.stringify({ pid: process.pid, startedAtMs: currentProcessStartedAtMs() + 1_000 }));
    assertPidTerminated(pidPath, join(sandbox, 'different-helper.mjs'));
    const livePidPath = join(sandbox, 'live.pid.json');
    const helper = writeHelper(sandbox, 'live-helper.mjs', `import{writeFileSync}from'node:fs';writeFileSync(${JSON.stringify(livePidPath)},JSON.stringify({pid:process.pid,startedAtMs:Date.now()-process.uptime()*1000}));setInterval(()=>{},1000);`);
    const child = spawn(process.execPath, [helper], { stdio: 'ignore' });
    try {
      await waitForFile(livePidPath);
      assert.throws(() => assertPidTerminated(livePidPath, helper), /survived wrapper cleanup/);
    } finally { child.kill(); }
  } finally { rmSync(sandbox, { recursive: true, force: true }); }
});

test('wrapper terminates non-reading and overflowing OS-temp helpers in both PowerShell hosts', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'codex-graft-toml-wrapper-'));
  try {
    for (const helperKind of ['hang', 'flood'] as const) {
      const pidPath = join(sandbox, `${helperKind}.pid`);
      const body = helperKind === 'hang'
        ? `import{writeFileSync}from'node:fs';writeFileSync(${JSON.stringify(pidPath)},JSON.stringify({pid:process.pid,startedAtMs:Date.now()-process.uptime()*1000}));setInterval(()=>{},1000);`
        : `import{writeFileSync}from'node:fs';writeFileSync(${JSON.stringify(pidPath)},JSON.stringify({pid:process.pid,startedAtMs:Date.now()-process.uptime()*1000}));process.stdout.write('x'.repeat(65));setInterval(()=>{},1000);`;
      const helper = writeHelper(sandbox, `${helperKind}.mjs`, body);
      for (const shell of ['powershell.exe', 'pwsh.exe']) {
        const command = `Import-Module ${psQuote(modulePath)} -Force; $text=('x' * 1048576); try { Invoke-CodexGraftTomlValidation -Text $text -ValidatorPath ${psQuote(helper)} -TimeoutMilliseconds 200; [Console]::Out.Write('NO_THROW') } catch { [Console]::Out.Write($_.Exception.Message) }`;
        const started = Date.now();
        const result = runPowerShell(shell, command);
        assert.equal(result.status, 0, `${helperKind}/${shell}: ${result.stderr}`);
        assert.equal(result.stdout, 'Invalid TOML configuration', `${helperKind}/${shell}: ${result.stderr}`);
        assert.ok(Date.now() - started < 4_000, `${helperKind}/${shell} return was not bounded`);
        assertPidTerminated(pidPath, helper);
      }
    }
  } finally { rmSync(sandbox, { recursive: true, force: true }); }
});

test('wrapper returns only the generic error for every helper failure seam', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'codex-graft-toml-seams-'));
  const sentinel = 'secret-input-must-not-echo';
  try {
    const nonzero = writeHelper(sandbox, 'nonzero.mjs', 'process.stderr.write("private failure");process.exit(2);');
    const unexpected = writeHelper(sandbox, 'unexpected.mjs', 'process.stdout.write("not-ok\\n");');
    for (const shell of ['powershell.exe', 'pwsh.exe']) {
      assertGenericFailure(shell, join(sandbox, 'missing.mjs'), sentinel);
      assertGenericFailure(shell, nonzero, sentinel);
      assertGenericFailure(shell, unexpected, sentinel);
      assertGenericFailure(shell, packagedValidator, sentinel);
    }
  } finally { rmSync(sandbox, { recursive: true, force: true }); }
});

test('wrapper rejects a temp lexical path whose junction ancestor escapes before helper execution', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'codex-graft-toml-junction-'));
  try {
    const linked = join(sandbox, 'linked');
    symlinkSync(join(root, 'scripts', 'windows'), linked, 'junction');
    const escapedHelper = join(linked, 'validate-codex-toml.mjs');
    for (const shell of ['powershell.exe', 'pwsh.exe']) assertGenericFailure(shell, escapedHelper, 'title = "must-not-run"');
  } finally { rmSync(sandbox, { recursive: true, force: true }); }
});

test('wrapper cleanup races and instant nonzero helpers always preserve the generic error', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'codex-graft-toml-cleanup-'));
  try {
    const instant = writeHelper(sandbox, 'instant.mjs', 'process.exit(2);');
    const race = writeHelper(sandbox, 'race.mjs', 'setTimeout(()=>process.exit(2),1);');
    for (const helper of [instant, race]) for (const shell of ['powershell.exe', 'pwsh.exe']) {
      const command = `Import-Module ${psQuote(modulePath)} -Force; $bad=$false; 1..20 | ForEach-Object { try { Invoke-CodexGraftTomlValidation -Text 'title = "x"' -ValidatorPath ${psQuote(helper)} -TimeoutMilliseconds 200; $bad=$true } catch { if ($_.Exception.Message -cne 'Invalid TOML configuration') { $bad=$true } } }; if ($bad) { [Console]::Out.Write('BAD') } else { [Console]::Out.Write('OK') }`;
      const result = runPowerShell(shell, command);
      assert.equal(result.status, 0, `${shell}: ${result.stderr}`);
      assert.equal(result.stdout, 'OK', `${shell}: ${result.stderr}`);
    }
  } finally { rmSync(sandbox, { recursive: true, force: true }); }
});

test('malformed TOML leaves config, backup, bridge, launcher, marker, and temporary files untouched in both hosts', () => {
  for (const shell of ['powershell.exe', 'pwsh.exe']) for (const malformed of ["value = 'unterminated", 'value = nope']) for (const args of [[], ['-Apply'], ['-Apply', '-WhatIf']]) {
    const sandbox = mkdtempSync(join(tmpdir(), 'codex-graft-toml-zero-write-'));
    try {
      const roots = { repository: join(sandbox, 'repository'), cache: join(sandbox, 'cache'), bridge: join(sandbox, 'bridge') };
      const config = join(roots.repository, '.codex', 'config.toml');
      mkdirSync(join(roots.repository, '.codex'), { recursive: true }); mkdirSync(roots.cache, { recursive: true }); writeFileSync(config, malformed, 'utf8');
      const before = readFileSync(config); const result = spawnSync(shell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', configurator, '-RepositoryRoot', roots.repository, '-CacheRoot', roots.cache, '-BridgeRoot', roots.bridge, '-AllowTestPaths', '-TestUserProfile', join(sandbox, 'profile'), ...args], { cwd: root, encoding: 'utf8', timeout: 15_000 });
      assert.notEqual(result.status, 0, `${shell}/${args.join(' ')} unexpectedly accepted malformed TOML`);
      assert.deepEqual(readFileSync(config), before, `${shell}/${args.join(' ')} changed config bytes`);
      assert.equal(existsSync(`${config}.codex-graft.bak`), false);
      assert.equal(existsSync(roots.bridge), false);
      assert.equal(existsSync(join(roots.bridge, 'Start-CodexGraftMcp.ps1')), false);
      assert.equal(existsSync(join(roots.bridge, '.codex-graft-bridge-v1')), false);
      assert.equal(readdirSync(join(roots.repository, '.codex')).some(name => name.endsWith('.tmp')), false);
    } finally { rmSync(sandbox, { recursive: true, force: true }); }
  }
});

test('real configurator preserves managed and legacy LF CRLF comment and EOF suffix bytes in both hosts', () => {
  const suffixes = ['\n\n# keep\n[model]\nprovider = "x"\n', '\r\n\r\n# keep\r\n[model]\r\nprovider = "x"\r\n', '\n[model]\nprovider = "[x]"'];
  for (const shell of ['powershell.exe', 'pwsh.exe']) for (const kind of ['managed', 'legacy'] as const) {
    for (const eol of ['\n', '\r\n']) {
      for (const suffix of suffixes) {
        const sandbox = mkdtempSync(join(tmpdir(), 'codex-graft-toml-bytes-'));
        try {
          const roots = { repository: join(sandbox, 'repository'), cache: join(sandbox, 'cache'), bridge: join(sandbox, 'bridge') };
          mkdirSync(join(roots.repository, '.codex'), { recursive: true });
          mkdirSync(roots.cache, { recursive: true });
          const profile = join(sandbox, 'profile');
          const config = join(roots.repository, '.codex', 'config.toml');
          const owned = kind === 'managed' ? managedBlock(roots, eol) : legacyBlock(roots, profile, eol);
          const prefix = `title = "before"${eol}`;
          writeFileSync(config, prefix + owned + suffix, 'utf8');
          runConfigurator(roots, ['-Apply'], shell);
          const actual = readFileSync(config);
          const expected = Buffer.from(prefix + managedBlock(roots, '\r\n').trimEnd() + eol + suffix, 'utf8');
          assert.deepEqual(actual, expected, `${kind}/${JSON.stringify(eol)}/${JSON.stringify(suffix)}`);
        } finally { rmSync(sandbox, { recursive: true, force: true }); }
      }
    }
  }
});

test('real configurator preserves BOM through legacy backup migration and rollback in both hosts, but never adds one', () => {
  for (const shell of ['powershell.exe', 'pwsh.exe']) {
    const sandbox = mkdtempSync(join(tmpdir(), 'codex-graft-toml-bom-'));
    try {
    const roots = { repository: join(sandbox, 'repository'), cache: join(sandbox, 'cache'), bridge: join(sandbox, 'bridge') };
    mkdirSync(join(roots.repository, '.codex'), { recursive: true });
    mkdirSync(roots.cache, { recursive: true });
    const config = join(roots.repository, '.codex', 'config.toml');
    const profile = join(sandbox, 'profile');
    const suffix = '\n# keep literal suffix\n';
    const legacyBytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(legacyBlock(roots, profile, '\n') + suffix, 'utf8')]);
    writeFileSync(config, legacyBytes);
    runConfigurator(roots, ['-Apply'], shell);
    const backup = `${config}.codex-graft.bak`;
    assert.deepEqual(readFileSync(backup), legacyBytes, 'legacy backup must retain its UTF-8 BOM');
    assert.deepEqual(readFileSync(config).subarray(0, 3), Buffer.from([0xef, 0xbb, 0xbf]), 'migration must retain config BOM');
    writeFileSync(config, managedBlock(roots, '\n') + suffix, 'utf8');
    runConfigurator(roots, ['-Rollback', '-Apply'], shell);
    assert.deepEqual(readFileSync(config), legacyBytes, 'rollback must restore exact BOM backup bytes');

    const plainRoot = mkdtempSync(join(tmpdir(), 'codex-graft-toml-no-bom-'));
    try {
      const plain = { repository: join(plainRoot, 'repository'), cache: join(plainRoot, 'cache'), bridge: join(plainRoot, 'bridge') };
      mkdirSync(join(plain.repository, '.codex'), { recursive: true });
      mkdirSync(plain.cache, { recursive: true });
      writeFileSync(join(plain.repository, '.codex', 'config.toml'), 'title = "plain"\n', 'utf8');
      runConfigurator(plain, ['-Apply'], shell);
      assert.notDeepEqual(readFileSync(join(plain.repository, '.codex', 'config.toml')).subarray(0, 3), Buffer.from([0xef, 0xbb, 0xbf]));
    } finally { rmSync(plainRoot, { recursive: true, force: true }); }
    } finally { rmSync(sandbox, { recursive: true, force: true }); }
  }
});
