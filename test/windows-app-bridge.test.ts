import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, parse } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';

const script = join(process.cwd(), 'scripts', 'windows', 'Start-CodexGraftMcp.ps1');
const powershell = 'powershell.exe';

function fixture(version: string, evidence: string): string {
  const root = join(pluginCacheRoot, version);
  mkdirSync(join(root, 'dist'), { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version }));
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

test('check selects the highest exact plugin and does not mutate the parent environment', () => {
  const before = process.env.CODEX_GRAFT_CACHE_ROOT;
  const check = JSON.parse(run(['-Check']));
  assert.deepEqual(check, {
    action: 'check', repositoryRoot, cacheRoot, pluginVersion: '0.2.0',
    cliPath: join(pluginCacheRoot, '0.2.0', 'dist', 'cli.js'), ready: true,
  });
  assert.equal(process.env.CODEX_GRAFT_CACHE_ROOT, before);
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
  writeFileSync(join(root, version, 'dist', 'cli.js'), '');
}
