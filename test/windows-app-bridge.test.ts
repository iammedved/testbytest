import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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

function fixtureIn(root: string, version: string): void {
  mkdirSync(join(root, version, 'dist'), { recursive: true });
  writeFileSync(join(root, version, 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version }));
  writeFileSync(join(root, version, 'dist', 'cli.js'), '');
}
