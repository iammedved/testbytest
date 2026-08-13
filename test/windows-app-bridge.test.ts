import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, parse } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';

const script = join(process.cwd(), 'scripts', 'windows', 'Start-CodexGraftMcp.ps1');
const configurator = join(process.cwd(), 'scripts', 'windows', 'Configure-CodexGraftProject.ps1');
const powershell = 'powershell.exe';

function fixture(version: string, evidence: string): string {
  const root = join(pluginCacheRoot, version);
  mkdirSync(join(root, 'dist'), { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version }));
  mkdirSync(join(root, '.codex-plugin'), { recursive: true });
  writeFileSync(join(root, '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'codex-graft', version }));
  writeFileSync(join(root, 'dist', 'cli.js'), `require('node:fs').writeFileSync(process.env.GRAFT_TEST_EVIDENCE, JSON.stringify(process.argv.slice(2)));`);
  return root;
}

const sandbox = mkdtempSync(join(tmpdir(), 'codex-graft-app-bridge-'));
const repositoryRoot = join(sandbox, 'repository');
const cacheRoot = join(sandbox, 'graphs');
const pluginCacheRoot = join(sandbox, 'plugins');
const evidence = join(sandbox, 'evidence.json');
mkdirSync(repositoryRoot, { recursive: true });
mkdirSync(cacheRoot, { recursive: true });
mkdirSync(pluginCacheRoot, { recursive: true });
fixture('0.1.0', evidence);
fixture('0.2.0', evidence);

function run(args: string[], overrides: { repository?: string; cache?: string; plugins?: string } = {}) {
  const result = spawnSync(powershell, [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script,
    '-RepositoryRoot', overrides.repository ?? repositoryRoot, '-CacheRoot', overrides.cache ?? cacheRoot,
    '-TestPluginCacheRoot', overrides.plugins ?? pluginCacheRoot, '-AllowTestPaths', ...args,
  ], { encoding: 'utf8', env: { ...process.env, GRAFT_TEST_EVIDENCE: evidence } });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout;
}

function runWithDefaultPluginCache(userProfile: string, args: string[]) {
  const result = spawnSync(powershell, [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script,
    '-RepositoryRoot', repositoryRoot, '-CacheRoot', cacheRoot, ...args,
  ], { encoding: 'utf8', env: { ...process.env, USERPROFILE: userProfile, GRAFT_TEST_EVIDENCE: evidence } });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout;
}

test('check selects the highest exact plugin and does not mutate the parent environment', () => {
  const before = process.env.CODEX_GRAFT_CACHE_ROOT;
  const check = JSON.parse(run(['-Check']));
  assert.deepEqual(check, {
    action: 'check', repositoryRoot, cacheRoot, pluginVersion: '0.2.0',
    cliPath: join(pluginCacheRoot, '0.2.0', 'dist', 'cli.js'), ready: true,
  });
  assert.equal(process.env.CODEX_GRAFT_CACHE_ROOT, before);
});

test('default resolver follows the Codex App marketplace and plugin cache layout', () => {
  const profile = mkdtempSync(join(tmpdir(), 'codex-graft-default-profile-'));
  const installedPluginRoot = join(
    profile, '.codex', 'plugins', 'cache', 'codex-graft-community', 'codex-graft',
  );
  fixtureIn(installedPluginRoot, '0.1.0');
  fixtureIn(installedPluginRoot, '0.2.0');

  const check = JSON.parse(runWithDefaultPluginCache(profile, ['-Check']));
  assert.equal(check.pluginVersion, '0.2.0');
  assert.equal(check.cliPath, join(installedPluginRoot, '0.2.0', 'dist', 'cli.js'));
  assert.equal(check.ready, true);
});

test('launch passes exactly mcp and the repository root to the validated CLI', () => {
  run([]);
  assert.equal(existsSync(evidence), true);
  assert.deepEqual(JSON.parse(readFileSync(evidence, 'utf8')), ['mcp', repositoryRoot]);
});

test('hostile inputs reject before a candidate CLI can execute', () => {
  const cases: Array<{ name: string; repository?: string; cache?: string; setup?: (root: string) => void }> = [
    { name: 'mismatched package name', setup: root => { fixtureIn(root, '0.3.0'); writeFileSync(join(root, '0.3.0', 'package.json'), JSON.stringify({ name: 'other', version: '0.3.0' })); } },
    { name: 'mismatched manifest version', setup: root => { fixtureIn(root, '0.3.0'); writeFileSync(join(root, '0.3.0', 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version: '0.3.1' })); } },
    { name: 'missing plugin manifest', setup: root => { fixtureIn(root, '0.3.0'); rmSync(join(root, '0.3.0', '.codex-plugin'), { recursive: true }); } },
    { name: 'foreign plugin manifest name', setup: root => { fixtureIn(root, '0.3.0'); writeFileSync(join(root, '0.3.0', '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'foreign-plugin', version: '0.3.0' })); } },
    { name: 'mismatched plugin manifest version', setup: root => { fixtureIn(root, '0.3.0'); writeFileSync(join(root, '0.3.0', '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'codex-graft', version: '0.3.1' })); } },
    { name: 'invalid semver directory', setup: root => fixtureIn(root, 'not-semver') },
    { name: 'missing CLI', setup: root => { mkdirSync(join(root, '0.3.0'), { recursive: true }); writeFileSync(join(root, '0.3.0', 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version: '0.3.0' })); } },
    { name: 'drive-relative repository', repository: 'C:relative' },
    { name: 'UNC cache', cache: '\\\\server\\share\\graphs' },
    { name: 'control character repository', repository: `${repositoryRoot}\u0001bad` },
    { name: 'candidate containment escape', setup: root => { mkdirSync(join(root, '0.3.0', 'dist'), { recursive: true }); writeFileSync(join(root, '0.3.0', 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version: '0.3.0' })); writeFileSync(join(root, 'outside.js'), ''); } },
  ];

  for (const hostile of cases) {
    const hostilePlugins = mkdtempSync(join(tmpdir(), 'codex-graft-hostile-'));
    if (hostile.setup) hostile.setup(hostilePlugins);
    writeFileSync(evidence, 'not-run');
    assert.throws(() => run(['-Check'], { repository: hostile.repository, cache: hostile.cache, plugins: hostilePlugins }), /absolute|UNC|control|candidate|manifest|version|CLI|plugin|cache|repository/i, hostile.name);
    assert.equal(readFileSync(evidence, 'utf8'), 'not-run', hostile.name);
  }
});

test('a reparse-point plugin candidate is rejected before its CLI can execute', (t) => {
  const hostilePlugins = mkdtempSync(join(tmpdir(), 'codex-graft-reparse-'));
  const outside = mkdtempSync(join(tmpdir(), 'codex-graft-outside-'));
  fixtureIn(outside, '0.4.0');
  try {
    symlinkSync(join(outside, '0.4.0'), join(hostilePlugins, '0.4.0'), 'junction');
  } catch {
    t.skip('this Windows account cannot create a junction fixture');
    return;
  }
  writeFileSync(evidence, 'not-run');
  assert.throws(() => run(['-Check'], { plugins: hostilePlugins }), /reparse/i);
  assert.equal(readFileSync(evidence, 'utf8'), 'not-run');
});

test('a dist junction to a malicious CLI is rejected before normal launch', (t) => {
  const hostilePlugins = mkdtempSync(join(tmpdir(), 'codex-graft-dist-junction-'));
  const outside = mkdtempSync(join(tmpdir(), 'codex-graft-malicious-'));
  mkdirSync(join(hostilePlugins, '0.3.0'), { recursive: true });
  writeFileSync(join(hostilePlugins, '0.3.0', 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version: '0.3.0' }));
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, 'cli.js'), `require('node:fs').writeFileSync(process.env.GRAFT_TEST_EVIDENCE, 'malicious-ran');`);
  try {
    symlinkSync(outside, join(hostilePlugins, '0.3.0', 'dist'), 'junction');
  } catch {
    t.skip('this Windows account cannot create a junction fixture');
    return;
  }
  writeFileSync(evidence, 'not-run');
  assert.throws(() => run([], { plugins: hostilePlugins }), /reparse|candidate|CLI/i);
  assert.equal(readFileSync(evidence, 'utf8'), 'not-run');
});

test('a directory named cli.js is rejected before launch', () => {
  const hostilePlugins = mkdtempSync(join(tmpdir(), 'codex-graft-cli-directory-'));
  mkdirSync(join(hostilePlugins, '0.3.0', 'dist', 'cli.js'), { recursive: true });
  writeFileSync(join(hostilePlugins, '0.3.0', 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version: '0.3.0' }));
  writeFileSync(evidence, 'not-run');
  assert.throws(() => run(['-Check'], { plugins: hostilePlugins }), /CLI|plugin/i);
  assert.equal(readFileSync(evidence, 'utf8'), 'not-run');
});

test('leading-zero versions are rejected and normal versions sort numerically', () => {
  const invalidPlugins = mkdtempSync(join(tmpdir(), 'codex-graft-leading-zero-'));
  fixtureIn(invalidPlugins, '01.2.3');
  assert.throws(() => run(['-Check'], { plugins: invalidPlugins }), /valid codex-graft plugin/i);
  const orderedPlugins = mkdtempSync(join(tmpdir(), 'codex-graft-semver-order-'));
  fixtureIn(orderedPlugins, '0.9.0');
  fixtureIn(orderedPlugins, '0.10.0');
  assert.equal(JSON.parse(run(['-Check'], { plugins: orderedPlugins })).pluginVersion, '0.10.0');
});

test('a literal drive root remains rooted in check output', () => {
  const driveRoot = parse(tmpdir()).root;
  const check = JSON.parse(run(['-Check'], { repository: driveRoot, cache: driveRoot }));
  assert.equal(check.repositoryRoot, driveRoot);
  assert.equal(check.cacheRoot, driveRoot);
});

test('a reparse-point ancestor of every supplied root is rejected before CLI execution', (t) => {
  const outside = mkdtempSync(join(tmpdir(), 'codex-graft-root-ancestor-outside-'));
  const junctionParent = mkdtempSync(join(tmpdir(), 'codex-graft-root-ancestor-link-'));
  const junction = join(junctionParent, 'linked');
  mkdirSync(join(outside, 'repository'), { recursive: true });
  mkdirSync(join(outside, 'graphs'), { recursive: true });
  mkdirSync(join(outside, 'plugins'), { recursive: true });
  fixtureIn(join(outside, 'plugins'), '0.3.0');
  try {
    symlinkSync(outside, junction, 'junction');
  } catch {
    t.skip('this Windows account cannot create a junction fixture');
    return;
  }
  const cases = [
    { name: 'repository root', overrides: { repository: join(junction, 'repository') }, args: [] },
    { name: 'cache root', overrides: { cache: join(junction, 'graphs') }, args: [] },
    { name: 'plugin cache root', overrides: { plugins: join(junction, 'plugins') }, args: ['-Check'] },
  ];
  for (const hostile of cases) {
    writeFileSync(evidence, 'not-run');
    assert.throws(() => run(hostile.args, hostile.overrides), /reparse/i, hostile.name);
    assert.equal(readFileSync(evidence, 'utf8'), 'not-run', hostile.name);
  }
});

function fixtureIn(root: string, version: string): void {
  mkdirSync(join(root, version, 'dist'), { recursive: true });
  writeFileSync(join(root, version, 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version }));
  mkdirSync(join(root, version, '.codex-plugin'), { recursive: true });
  writeFileSync(join(root, version, '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'codex-graft', version }));
  writeFileSync(join(root, version, 'dist', 'cli.js'), '');
}

function runConfigurator(args: string[], roots: { repository: string; cache: string; bridge: string }) {
  const testUserProfile = join(parse(roots.repository).dir, 'profile');
  const result = spawnSync(powershell, [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', configurator,
    '-RepositoryRoot', roots.repository, '-CacheRoot', roots.cache, '-BridgeRoot', roots.bridge,
    '-AllowTestPaths', '-TestUserProfile', testUserProfile, ...args,
  ], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

function tomlPath(path: string): string { return path.replace(/\\/g, '\\\\'); }

test('configurator check and WhatIf leave absent config and bridge absent', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-check-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  mkdirSync(roots.repository, { recursive: true });
  mkdirSync(roots.cache, { recursive: true });
  const config = join(roots.repository, '.codex', 'config.toml');

  const check = runConfigurator([], roots);
  assert.equal(check.action, 'check');
  assert.equal(existsSync(config), false);
  assert.equal(existsSync(roots.bridge), false);

  const whatIf = runConfigurator(['-Apply', '-WhatIf'], roots);
  assert.equal(whatIf.action, 'whatif');
  assert.equal(existsSync(config), false);
  assert.equal(existsSync(roots.bridge), false);
});

test('configurator Apply installs one owned block and preserves unrelated TOML idempotently', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-apply-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  mkdirSync(join(roots.repository, '.codex'), { recursive: true });
  mkdirSync(roots.cache, { recursive: true });
  const config = join(roots.repository, '.codex', 'config.toml');
  const unrelated = 'model = "gpt-5.6"\n\n[mcp_servers.other]\ncommand = "other.exe"\n';
  writeFileSync(config, unrelated);

  const first = runConfigurator(['-Apply'], roots);
  assert.equal(first.action, 'apply');
  assert.equal(first.bridgeInstalled, true);
  assert.equal(first.configMatches, true);
  const once = readFileSync(config, 'utf8');
  assert.equal(once.includes(unrelated), true);
  assert.equal((once.match(/\[mcp_servers\.codex-graft\]/g) ?? []).length, 1);
  assert.equal(once.includes('# codex-graft-project-bridge:v1'), true);
  assert.equal(once.includes(`cwd = ${JSON.stringify(roots.bridge)}`), true);
  assert.equal(once.includes('required = true'), true);
  assert.equal(once.includes('tool_timeout_sec = 30'), true);
  assert.equal(once.includes('GRAFT_ROOT'), false);
  assert.equal(once.includes('0.1.0'), false);
  assert.equal(existsSync(join(roots.bridge, 'Start-CodexGraftMcp.ps1')), true);

  runConfigurator(['-Apply'], roots);
  assert.equal(readFileSync(config, 'utf8'), once);
});

test('configurator migrates only the exact legacy env block and backs it up for rollback', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-legacy-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  mkdirSync(join(roots.repository, '.codex'), { recursive: true });
  mkdirSync(roots.cache, { recursive: true });
  const config = join(roots.repository, '.codex', 'config.toml');
  const profile = join(root, 'profile'); const legacy = `[mcp_servers.codex-graft]\ncommand = "node"\nargs = ["${tomlPath(profile)}\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\codex-graft\\\\0.1.0\\\\dist\\\\cli.js", "mcp", "${tomlPath(roots.repository)}"]\ncwd = "${tomlPath(profile)}\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\codex-graft\\\\0.1.0"\nrequired = true\ntool_timeout_sec = 30\n\n[mcp_servers.codex-graft.env]\nCODEX_GRAFT_CACHE_ROOT = "${tomlPath(roots.cache)}"\n`;
  writeFileSync(config, legacy);
  runConfigurator(['-Apply'], roots);
  const backup = `${config}.codex-graft.bak`;
  assert.equal(readFileSync(backup, 'utf8'), legacy);
  const migrated = readFileSync(config, 'utf8');
  assert.equal(migrated.includes('0.1.0'), false);
  const rolledBack = runConfigurator(['-Rollback', '-Apply'], roots);
  assert.equal(rolledBack.action, 'rollback');
  assert.equal(readFileSync(config, 'utf8'), legacy);
});

test('configurator migrates the exact documented multiline literal legacy block', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-documented-legacy-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  const profile = join(root, 'profile');
  const plugin = join(profile, '.codex', 'plugins', 'cache', 'codex-graft-community', 'codex-graft', '0.1.0');
  mkdirSync(join(roots.repository, '.codex'), { recursive: true });
  mkdirSync(roots.cache, { recursive: true });
  const config = join(roots.repository, '.codex', 'config.toml');
  const legacy = `model_reasoning_summary = "concise"\n\n# trusted project same-id override\n[mcp_servers.codex-graft]\ncommand = "node"\nargs = [\n  '${plugin}\\dist\\cli.js',\n  "mcp",\n  '${roots.repository}',\n]\ncwd = '${plugin}'\nrequired = true\ntool_timeout_sec = 30\n\n[mcp_servers.codex-graft.env]\nCODEX_GRAFT_CACHE_ROOT = '${roots.cache}'\n`;
  writeFileSync(config, legacy);

  const check = runConfigurator([], roots);
  assert.equal(check.action, 'check');
  assert.equal(readFileSync(config, 'utf8'), legacy);
  assert.equal(existsSync(`${config}.codex-graft.bak`), false);
  assert.equal(existsSync(roots.bridge), false);

  runConfigurator(['-Apply'], roots);
  assert.equal(readFileSync(`${config}.codex-graft.bak`, 'utf8'), legacy);
  assert.equal(readFileSync(config, 'utf8').includes('0.1.0'), false);
});

test('configurator rejects a documented multiline legacy block with an extra argument', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-documented-reject-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  const profile = join(root, 'profile');
  const plugin = join(profile, '.codex', 'plugins', 'cache', 'codex-graft-community', 'codex-graft', '0.1.0');
  mkdirSync(join(roots.repository, '.codex'), { recursive: true });
  mkdirSync(roots.cache, { recursive: true });
  writeFileSync(join(roots.repository, '.codex', 'config.toml'), `[mcp_servers.codex-graft]\ncommand = "node"\nargs = [\n  '${plugin}\\dist\\cli.js',\n  "mcp",\n  "--foreign",\n  '${roots.repository}',\n]\ncwd = '${plugin}'\nrequired = true\ntool_timeout_sec = 30\n\n[mcp_servers.codex-graft.env]\nCODEX_GRAFT_CACHE_ROOT = '${roots.cache}'\n`);
  assert.throws(() => runConfigurator([], roots), /exact legacy|unowned/i);
  assert.equal(existsSync(roots.bridge), false);
});

test('configurator rejects foreign env keys and nested codex-graft tables after legacy cache', () => {
  for (const [name, suffix] of [
    ['foreign env key', 'FOREIGN = "x"\n'],
    ['nested codex-graft table', '[mcp_servers.codex-graft.env.foreign]\nvalue = "x"\n'],
  ] as const) {
    const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-legacy-tail-'));
    const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
    const profile = join(root, 'profile');
    const plugin = join(profile, '.codex', 'plugins', 'cache', 'codex-graft-community', 'codex-graft', '0.1.0');
    mkdirSync(join(roots.repository, '.codex'), { recursive: true });
    mkdirSync(roots.cache, { recursive: true });
    writeFileSync(join(roots.repository, '.codex', 'config.toml'), `[mcp_servers.codex-graft]\ncommand = "node"\nargs = [\n  '${plugin}\\dist\\cli.js',\n  "mcp",\n  '${roots.repository}',\n]\ncwd = '${plugin}'\nrequired = true\ntool_timeout_sec = 30\n\n[mcp_servers.codex-graft.env]\nCODEX_GRAFT_CACHE_ROOT = '${roots.cache}'\n${suffix}`);
    assert.throws(() => runConfigurator([], roots), /exact legacy|unowned|unknown|foreign|ambiguous|invalid TOML/i, name);
    assert.equal(existsSync(roots.bridge), false, name);
  }
});

test('configurator fails closed on unowned bridge content and duplicate managed sections', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-reject-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  mkdirSync(roots.repository, { recursive: true });
  mkdirSync(roots.cache, { recursive: true });
  mkdirSync(roots.bridge, { recursive: true });
  writeFileSync(join(roots.bridge, 'foreign.txt'), 'foreign');
  assert.throws(() => runConfigurator(['-Apply'], roots), /unowned/i);
  mkdirSync(join(roots.repository, '.codex'), { recursive: true });
  writeFileSync(join(roots.repository, '.codex', 'config.toml'), '# codex-graft:begin\n[mcp_servers.codex-graft]\n# codex-graft:end\n# codex-graft:begin\n[mcp_servers.codex-graft]\n# codex-graft:end\n');
  assert.throws(() => runConfigurator([], roots), /duplicate|TOML/i);
});

test('configurator detects a tampered owned launcher before repeat apply', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-tamper-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  mkdirSync(roots.repository, { recursive: true });
  mkdirSync(roots.cache, { recursive: true });
  runConfigurator(['-Apply'], roots);
  writeFileSync(join(roots.bridge, 'Start-CodexGraftMcp.ps1'), 'tampered');
  assert.throws(() => runConfigurator(['-Apply'], roots), /unowned|ownership|ACL/i);
});

test('configurator rejects every non-exact legacy parent and environment field', () => {
  const invalidLegacy = [
    {
      name: 'foreign version-pinned CLI parent',
      args: '"C:\\\\attack\\\\0.1.0\\\\dist\\\\cli.js", "mcp", "REPOSITORY"',
      cwd: 'C:\\\\attack\\\\0.1.0',
      cache: 'CACHE',
    },
    {
      name: 'extra launcher argument',
      args: '"C:\\\\Users\\\\test\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\0.1.0\\\\dist\\\\cli.js", "mcp", "REPOSITORY", "--foreign"',
      cwd: 'C:\\\\Users\\\\test\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\0.1.0',
      cache: 'CACHE',
    },
    {
      name: 'wrong repository argument',
      args: '"C:\\\\Users\\\\test\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\0.1.0\\\\dist\\\\cli.js", "mcp", "C:\\\\foreign"',
      cwd: 'C:\\\\Users\\\\test\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\0.1.0',
      cache: 'CACHE',
    },
    {
      name: 'cwd outside version parent',
      args: '"C:\\\\Users\\\\test\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\0.1.0\\\\dist\\\\cli.js", "mcp", "REPOSITORY"',
      cwd: 'C:\\\\Users\\\\test\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\0.2.0',
      cache: 'CACHE',
    },
    {
      name: 'foreign cache environment value',
      args: '"C:\\\\Users\\\\test\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\0.1.0\\\\dist\\\\cli.js", "mcp", "REPOSITORY"',
      cwd: 'C:\\\\Users\\\\test\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\0.1.0',
      cache: 'C:\\\\foreign-cache',
    },
  ];

  for (const fixture of invalidLegacy) {
    const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-legacy-reject-'));
    const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
    mkdirSync(join(roots.repository, '.codex'), { recursive: true });
    mkdirSync(roots.cache, { recursive: true });
    writeFileSync(join(roots.repository, '.codex', 'config.toml'), `[mcp_servers.codex-graft]\ncommand = "node"\nargs = [${fixture.args.replace('REPOSITORY', roots.repository)}]\ncwd = "${fixture.cwd}"\nrequired = true\ntool_timeout_sec = 30\n\n[mcp_servers.codex-graft.env]\nCODEX_GRAFT_CACHE_ROOT = "${fixture.cache.replace('CACHE', roots.cache)}"\n`);
    assert.throws(() => runConfigurator([], roots), /exact legacy|unowned|unknown|foreign|malformed|TOML/i, fixture.name);
  }
});

test('configurator rejects an owned bridge whose root FullControl ACE stops inheriting', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-acl-inheritance-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  mkdirSync(roots.repository, { recursive: true });
  mkdirSync(roots.cache, { recursive: true });
  runConfigurator(['-Apply'], roots);

  const tamper = spawnSync(powershell, [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
    "$item = Get-Item -LiteralPath $env:CODEX_GRAFT_TEST_BRIDGE; $acl = $item.GetAccessControl(); $acl.SetAccessRuleProtection($true, $false); foreach ($rule in @($acl.Access)) { [void]$acl.RemoveAccessRuleSpecific($rule) }; foreach ($identity in @([Security.Principal.WindowsIdentity]::GetCurrent().User, (New-Object Security.Principal.SecurityIdentifier('S-1-5-18')))) { $rule = New-Object Security.AccessControl.FileSystemAccessRule($identity, [Security.AccessControl.FileSystemRights]::FullControl, [Security.AccessControl.InheritanceFlags]::None, [Security.AccessControl.PropagationFlags]::None, [Security.AccessControl.AccessControlType]::Allow); [void]$acl.AddAccessRule($rule) }; $item.SetAccessControl($acl)",
  ], { encoding: 'utf8', env: { ...process.env, CODEX_GRAFT_TEST_BRIDGE: roots.bridge } });
  assert.equal(tamper.status, 0, tamper.stderr);

  assert.throws(() => runConfigurator(['-Apply'], roots), /unowned|ownership|ACL/i);
});

test('configurator rejects a marked block with an extra launcher argument', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-marked-extra-arg-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  mkdirSync(join(roots.repository, '.codex'), { recursive: true });
  mkdirSync(roots.cache, { recursive: true });
  const launcher = join(roots.bridge, 'Start-CodexGraftMcp.ps1');
  writeFileSync(join(roots.repository, '.codex', 'config.toml'), `# codex-graft-project-bridge:v1\n[mcp_servers.codex-graft]\ncommand = "powershell.exe"\nargs = [\n  "-NoProfile",\n  "-ExecutionPolicy",\n  "Bypass",\n  "-File",\n  '${launcher}',\n  "-RepositoryRoot",\n  '${roots.repository}',\n  "-CacheRoot",\n  '${roots.cache}',\n  "-foreign",\n]\ncwd = '${roots.bridge}'\nrequired = true\ntool_timeout_sec = 30\n`);
  assert.throws(() => runConfigurator([], roots), /unknown|malformed|unowned|exact/i);
});

test('configurator rejects a .codex junction before config or backup can escape the repository', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-codex-junction-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  const outside = join(root, 'outside');
  mkdirSync(roots.repository, { recursive: true });
  mkdirSync(roots.cache, { recursive: true });
  mkdirSync(outside, { recursive: true });
  try {
    symlinkSync(outside, join(roots.repository, '.codex'), 'junction');
  } catch {
    t.skip('this Windows account cannot create a junction fixture');
    return;
  }
  assert.throws(() => runConfigurator(['-Apply'], roots), /reparse|\.codex|containment/i);
  assert.equal(existsSync(join(outside, 'config.toml')), false);
  assert.equal(existsSync(roots.bridge), false);
});

test('configurator rejects deny, foreign, missing, and weak ACLs on the installed bridge root', () => {
  const aclCases = [
    {
      name: 'deny',
      rule: '$acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule((New-Object Security.Principal.SecurityIdentifier(\'S-1-5-11\')), [Security.AccessControl.FileSystemRights]::ReadAndExecute, [Security.AccessControl.InheritanceFlags]::None, [Security.AccessControl.PropagationFlags]::None, [Security.AccessControl.AccessControlType]::Deny)))',
    },
    {
      name: 'foreign',
      rule: '$acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule((New-Object Security.Principal.SecurityIdentifier(\'S-1-5-11\')), [Security.AccessControl.FileSystemRights]::FullControl, [Security.AccessControl.InheritanceFlags]::None, [Security.AccessControl.PropagationFlags]::None, [Security.AccessControl.AccessControlType]::Allow)))',
    },
    {
      name: 'missing SYSTEM',
      rule: 'foreach ($ace in @($acl.Access | Where-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -eq \'S-1-5-18\' })) { [void]$acl.RemoveAccessRuleSpecific($ace) }',
    },
    {
      name: 'weak current user',
      rule: '$me = [Security.Principal.WindowsIdentity]::GetCurrent().User; foreach ($ace in @($acl.Access | Where-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -eq $me.Value })) { [void]$acl.RemoveAccessRuleSpecific($ace) }; $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($me, [Security.AccessControl.FileSystemRights]::ReadAndExecute, [Security.AccessControl.InheritanceFlags]\'ContainerInherit, ObjectInherit\', [Security.AccessControl.PropagationFlags]::None, [Security.AccessControl.AccessControlType]::Allow)))',
    },
  ];
  for (const aclCase of aclCases) {
    const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-acl-negative-'));
    const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
    mkdirSync(roots.repository, { recursive: true });
    mkdirSync(roots.cache, { recursive: true });
    runConfigurator(['-Apply'], roots);
    const tamper = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `$item = Get-Item -LiteralPath $env:CODEX_GRAFT_TEST_BRIDGE; $acl = $item.GetAccessControl(); ${aclCase.rule}; $item.SetAccessControl($acl)`], { encoding: 'utf8', env: { ...process.env, CODEX_GRAFT_TEST_BRIDGE: roots.bridge } });
    assert.equal(tamper.status, 0, `${aclCase.name}: ${tamper.stderr}`);
    assert.throws(() => runConfigurator(['-Apply'], roots), /unowned|ownership|ACL|access/i, aclCase.name);
  }
});

test('configurator rejects a reparse-point migration backup before it can escape containment', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-backup-reparse-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  mkdirSync(join(roots.repository, '.codex'), { recursive: true });
  mkdirSync(roots.cache, { recursive: true });
  const config = join(roots.repository, '.codex', 'config.toml');
  const backup = `${config}.codex-graft.bak`;
  const outside = join(root, 'outside');
  const profile = join(root, 'profile'); const legacy = `[mcp_servers.codex-graft]\ncommand = "node"\nargs = ["${tomlPath(profile)}\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\codex-graft\\\\0.1.0\\\\dist\\\\cli.js", "mcp", "${tomlPath(roots.repository)}"]\ncwd = "${tomlPath(profile)}\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\codex-graft\\\\0.1.0"\nrequired = true\ntool_timeout_sec = 30\n\n[mcp_servers.codex-graft.env]\nCODEX_GRAFT_CACHE_ROOT = "${tomlPath(roots.cache)}"\n`;
  writeFileSync(config, legacy);
  mkdirSync(outside, { recursive: true });
  try {
    symlinkSync(outside, backup, 'junction');
  } catch {
    t.skip('this Windows account cannot create a backup junction fixture');
    return;
  }
  assert.throws(() => runConfigurator(['-Apply'], roots), /reparse|backup|containment/i);
  assert.equal(readFileSync(config, 'utf8'), legacy);
  assert.equal(existsSync(join(outside, 'config.toml')), false);
});

test('configurator atomic test failure preserves config bytes and leaves no temporary residue', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-config-atomic-failure-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  mkdirSync(roots.repository, { recursive: true });
  mkdirSync(roots.cache, { recursive: true });
  runConfigurator(['-Apply'], roots);
  const config = join(roots.repository, '.codex', 'config.toml');
  const before = readFileSync(config, 'utf8');
  assert.throws(() => runConfigurator(['-Apply', '-AtomicFailureForTest'], roots), /atomic test failure/i);
  assert.equal(readFileSync(config, 'utf8'), before);
  assert.equal(readdirSync(join(roots.repository, '.codex')).some(name => name.endsWith('.tmp')), false);
});

test('configurator accepts only the documented UserProfile legacy plugin parent', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-exact-legacy-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  mkdirSync(join(roots.repository, '.codex'), { recursive: true }); mkdirSync(roots.cache, { recursive: true });
  const cli = 'C:\\attack\\.codex\\plugins\\cache\\codex-graft-community\\codex-graft\\0.1.0\\dist\\cli.js';
  writeFileSync(join(roots.repository, '.codex', 'config.toml'), `[mcp_servers.codex-graft]\ncommand = "node"\nargs = ["${cli.replace(/\\/g, '\\\\')}", "mcp", "${tomlPath(roots.repository)}"]\ncwd = "C:\\\\attack\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\codex-graft\\\\0.1.0"\nrequired = true\ntool_timeout_sec = 30\n\n[mcp_servers.codex-graft.env]\nCODEX_GRAFT_CACHE_ROOT = "${tomlPath(roots.cache)}"\n`);
  assert.throws(() => runConfigurator([], roots), /exact legacy|unowned/i);
});

test('configurator preserves literal unrelated suffix bytes and rejects malformed unrelated TOML', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-toml-integrity-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  mkdirSync(join(roots.repository, '.codex'), { recursive: true }); mkdirSync(roots.cache, { recursive: true });
  const profile = join(root, 'profile'); const config = join(roots.repository, '.codex', 'config.toml'); const legacy = `[mcp_servers.codex-graft]\ncommand = "node"\nargs = ["${tomlPath(profile)}\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\codex-graft\\\\0.1.0\\\\dist\\\\cli.js", "mcp", "${tomlPath(roots.repository)}"]\ncwd = "${tomlPath(profile)}\\\\.codex\\\\plugins\\\\cache\\\\codex-graft-community\\\\codex-graft\\\\0.1.0"\nrequired = true\ntool_timeout_sec = 30\n\n[mcp_servers.codex-graft.env]\nCODEX_GRAFT_CACHE_ROOT = "${tomlPath(roots.cache)}"`;
  const suffix = '\r\n\r\n# literal separator\r\n[other]\r\nvalue = "keep"\r\n'; writeFileSync(config, `${legacy}${suffix}`);
  runConfigurator(['-Apply'], roots); assert.equal(readFileSync(config, 'utf8').endsWith(suffix), true);
  writeFileSync(config, '[other]\nvalue = "unterminated\n'); assert.throws(() => runConfigurator([], roots), /malformed|TOML/i);
});

test('configurator rejects a bridge ancestor junction before any bridge or config write', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-bridge-ancestor-')); const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'linked', 'new-bridge') };
  const outside = join(root, 'outside'); mkdirSync(roots.repository, { recursive: true }); mkdirSync(roots.cache, { recursive: true }); mkdirSync(outside, { recursive: true });
  try { symlinkSync(outside, join(root, 'linked'), 'junction'); } catch { t.skip('this Windows account cannot create a bridge-ancestor junction'); return; }
  assert.throws(() => runConfigurator(['-Apply'], roots), /reparse/i); assert.equal(existsSync(join(outside, 'new-bridge')), false); assert.equal(existsSync(join(roots.repository, '.codex', 'config.toml')), false);
});

test('configurator rejects a weak launcher descendant ACL and atomic launcher failure preserves bytes', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-launcher-safety-')); const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  mkdirSync(roots.repository, { recursive: true }); mkdirSync(roots.cache, { recursive: true }); runConfigurator(['-Apply'], roots);
  const launcher = join(roots.bridge, 'Start-CodexGraftMcp.ps1'); const before = readFileSync(launcher, 'utf8');
  assert.throws(() => runConfigurator(['-Apply', '-AtomicLauncherFailureForTest'], roots), /atomic launcher test failure/i); assert.equal(readFileSync(launcher, 'utf8'), before); assert.equal(readdirSync(roots.bridge).some(name => name.endsWith('.tmp')), false);
  const tamper = spawnSync(powershell, ['-NoProfile', '-Command', "$i=Get-Item -LiteralPath $env:P;$a=$i.GetAccessControl();$m=[Security.Principal.WindowsIdentity]::GetCurrent().User;foreach($r in @($a.Access|?{$_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -eq $m.Value})){[void]$a.RemoveAccessRuleSpecific($r)};$a.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($m,[Security.AccessControl.FileSystemRights]::ReadAndExecute,[Security.AccessControl.InheritanceFlags]::None,[Security.AccessControl.PropagationFlags]::None,[Security.AccessControl.AccessControlType]::Allow)));$i.SetAccessControl($a)"], { encoding: 'utf8', env: { ...process.env, P: launcher } });
  assert.equal(tamper.status, 0, tamper.stderr); assert.throws(() => runConfigurator([], roots), /unowned|ownership|ACL/i); assert.throws(() => runConfigurator(['-Apply'], roots), /unowned|ownership|ACL/i);
});

test('configurator upgrades only a hash-bound owned bridge and migrates the legacy marker', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-bridge-upgrade-'));
  const roots = { repository: join(root, 'repository'), cache: join(root, 'graphs'), bridge: join(root, 'bridge') };
  const oldSource = join(root, 'old-launcher.ps1');
  const newSource = join(root, 'new-launcher.ps1');
  const finalSource = join(root, 'final-launcher.ps1');
  const oldBytes = '[CmdletBinding()] param() "old"\n';
  const newBytes = '[CmdletBinding()] param() "new"\n';
  const finalBytes = '[CmdletBinding()] param() "final"\n';
  mkdirSync(roots.repository, { recursive: true });
  mkdirSync(roots.cache, { recursive: true });
  writeFileSync(oldSource, oldBytes);
  writeFileSync(newSource, newBytes);
  writeFileSync(finalSource, finalBytes);

  runConfigurator(['-Apply', '-TestSourceLauncher', oldSource], roots);
  const launcher = join(roots.bridge, 'Start-CodexGraftMcp.ps1');
  const marker = join(roots.bridge, '.codex-graft-bridge-v1');
  const oldHash = createHash('sha256').update(oldBytes).digest('hex');
  assert.match(readFileSync(marker, 'utf8'), new RegExp(`^codex-graft-bridge:v2\\nsha256=${oldHash}\\n$`));

  writeFileSync(marker, 'codex-graft-bridge:v1\n');
  assert.throws(
    () => runConfigurator(['-TestSourceLauncher', newSource], roots),
    /unowned|ownership/i,
  );
  const check = runConfigurator([
    '-TestSourceLauncher', newSource, '-TestLegacyLauncherSha256', oldHash,
  ], roots);
  assert.equal(check.bridgeInstalled, false);
  assert.equal(check.bridgeUpgradeRequired, true);
  assert.equal(readFileSync(launcher, 'utf8'), oldBytes);

  const applied = runConfigurator([
    '-Apply', '-TestSourceLauncher', newSource, '-TestLegacyLauncherSha256', oldHash,
  ], roots);
  const newHash = createHash('sha256').update(newBytes).digest('hex');
  assert.equal(applied.bridgeInstalled, true);
  assert.equal(applied.bridgeUpgradeRequired, false);
  assert.equal(readFileSync(launcher, 'utf8'), newBytes);
  assert.equal(readFileSync(marker, 'utf8'), `codex-graft-bridge:v2\nsha256=${newHash}\n`);

  assert.throws(
    () => runConfigurator(['-Apply', '-TestSourceLauncher', finalSource, '-TransitionMarkerFailureForTest'], roots),
    /transition marker test failure/i,
  );
  assert.equal(readFileSync(launcher, 'utf8'), newBytes);
  assert.equal(runConfigurator(['-Apply', '-TestSourceLauncher', finalSource], roots).bridgeInstalled, true);

  writeFileSync(newSource, '[CmdletBinding()] param() "newer"\n');
  assert.throws(
    () => runConfigurator(['-Apply', '-TestSourceLauncher', newSource, '-FinalMarkerFailureForTest'], roots),
    /final marker test failure/i,
  );
  assert.equal(readFileSync(launcher, 'utf8'), '[CmdletBinding()] param() "newer"\n');
  assert.equal(runConfigurator(['-Apply', '-TestSourceLauncher', newSource], roots).bridgeInstalled, true);
});

test('configurator refuses every test seam when any operational root is outside OS temp', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-test-seam-boundary-'));
  const result = spawnSync(powershell, [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', configurator,
    '-RepositoryRoot', process.cwd(), '-CacheRoot', cacheRoot, '-BridgeRoot', join(root, 'bridge'),
    '-AllowTestPaths', '-TestLegacyLauncherSha256', 'a'.repeat(64),
  ], { encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(`${result.stderr}${result.stdout}`, /test seams.*OS temp/i);
});
