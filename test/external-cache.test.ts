import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  configureExternalCacheRoot,
  externalContextDirFor,
  prepareConfiguredExternalContextDir,
  resolveExternalCacheRoot,
} from '../src/context/external-cache.js';
import { contextDirFor } from '../src/context/node-file.js';

test('Windows repositories receive stable opaque SHA-256 namespaces', () => {
  const expected = '018bcc34bafd95ec91c319887cbb03d6a6d400e17e8e1bd510acc0457afa159f';
  assert.equal(
    externalContextDirFor('D:\\CRM\\Githubclone', { cacheRoot: 'D:\\CodexGraft\\graphs', platform: 'win32' }),
    `D:\\CodexGraft\\graphs\\${expected}`,
  );
  assert.equal(
    externalContextDirFor('d:/crm/githubclone/', { cacheRoot: 'D:\\CodexGraft\\graphs', platform: 'win32' }),
    `D:\\CodexGraft\\graphs\\${expected}`,
  );
  assert.notEqual(
    externalContextDirFor('D:\\CRM\\Other', { cacheRoot: 'D:\\CodexGraft\\graphs', platform: 'win32' }),
    `D:\\CodexGraft\\graphs\\${expected}`,
  );
  assert.doesNotMatch(expected, /crm|githubclone/i);
});

test('cache root resolution is explicit, local, absolute, and fail-closed', () => {
  assert.equal(resolveExternalCacheRoot({ env: { CODEX_GRAFT_CACHE_ROOT: 'D:\\CodexGraft\\graphs' }, platform: 'win32' }), 'D:\\CodexGraft\\graphs');
  assert.equal(resolveExternalCacheRoot({ env: { LOCALAPPDATA: 'C:\\Users\\Krony\\AppData\\Local' }, platform: 'win32' }), 'C:\\Users\\Krony\\AppData\\Local\\CodexGraft\\graphs');
  assert.equal(resolveExternalCacheRoot({ env: { XDG_CACHE_HOME: '/var/cache/me' }, platform: 'linux', homeDir: '/home/me' }), '/var/cache/me/codex-graft/graphs');
  assert.equal(resolveExternalCacheRoot({ env: {}, platform: 'linux', homeDir: '/home/me' }), '/home/me/.cache/codex-graft/graphs');

  for (const value of ['relative/cache', 'file:///D:/cache', 'https://example.test/cache', '\\\\server\\share', '//server/share', '\\\\?\\D:\\cache', 'D:\\bad\u0000path']) {
    assert.throws(() => resolveExternalCacheRoot({ env: { CODEX_GRAFT_CACHE_ROOT: value }, platform: 'win32' }), /cache root/i, value);
  }
  assert.throws(
    () => externalContextDirFor('D:\\CRM\\Githubclone', { cacheRoot: 'D:\\CRM\\Githubclone\\.cache', platform: 'win32' }),
    /outside the repository/i,
  );
});

test('an existing namespace reparse point is rejected before graph access', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'codex-graft-cache-'));
  const repo = join(base, 'repo');
  const cacheRoot = join(base, 'cache');
  const elsewhere = join(base, 'elsewhere');
  mkdirSync(repo);
  mkdirSync(cacheRoot);
  mkdirSync(elsewhere);
  const namespace = externalContextDirFor(repo, { cacheRoot });
  try {
    symlinkSync(elsewhere, namespace, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    t.skip(`symlink unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  assert.throws(() => externalContextDirFor(repo, { cacheRoot }), /reparse|symbolic link/i);
});

test('a reparse point in the cache-root ancestry is rejected', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'codex-graft-cache-parent-'));
  const real = join(base, 'real');
  const linked = join(base, 'linked');
  mkdirSync(real);
  try {
    symlinkSync(real, linked, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    t.skip(`symlink unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  assert.throws(() => resolveExternalCacheRoot({ cacheRoot: join(linked, 'graphs') }), /reparse|symbolic link/i);
});

test('contextDirFor keeps explicit --dir first and otherwise honors the MCP cache root', () => {
  try {
    configureExternalCacheRoot('D:\\CodexGraft\\graphs');
    assert.equal(contextDirFor('D:\\CRM\\Githubclone', 'D:\\manual-graph'), 'D:\\manual-graph');
    assert.equal(contextDirFor('D:\\CRM\\Githubclone'), 'D:\\CodexGraft\\graphs\\018bcc34bafd95ec91c319887cbb03d6a6d400e17e8e1bd510acc0457afa159f');
  } finally {
    configureExternalCacheRoot(undefined);
  }
});

test('preparing an MCP namespace creates a private local directory', () => {
  const base = mkdtempSync(join(tmpdir(), 'codex-graft-private-cache-'));
  const repo = join(base, 'repo');
  const cacheRoot = join(base, 'graphs');
  mkdirSync(repo);
  try {
    configureExternalCacheRoot(cacheRoot);
    const namespace = prepareConfiguredExternalContextDir(repo);
    assert.equal(existsSync(namespace), true);
    assert.equal(lstatSync(namespace).isDirectory(), true);
    if (process.platform !== 'win32') assert.equal(lstatSync(namespace).mode & 0o777, 0o700);
  } finally {
    configureExternalCacheRoot(undefined);
  }
});

test('standalone CLI honors CODEX_GRAFT_CACHE_ROOT without touching repo/graft', () => {
  const repo = mkdtempSync(join(tmpdir(), 'codex-graft-cli-external-repo-'));
  const cacheRoot = mkdtempSync(join(tmpdir(), 'codex-graft-cli-external-cache-'));
  mkdirSync(join(repo, 'src'));
  writeFileSync(join(repo, 'src', 'math.ts'), 'export function add(a: number, b: number) { return a + b; }\n');
  execFileSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'build', repo], {
    cwd: process.cwd(),
    env: { ...process.env, CODEX_GRAFT_CACHE_ROOT: cacheRoot },
    stdio: 'pipe',
  });
  const entries = readdirSync(cacheRoot);
  assert.equal(entries.length, 1);
  assert.match(entries[0], /^[a-f0-9]{64}$/);
  const namespace = join(cacheRoot, entries[0]);
  assert.equal(existsSync(join(namespace, '.graph', 'wiring.json')), true);
  if (process.platform !== 'win32') assert.equal(lstatSync(namespace).mode & 0o777, 0o700);
  assert.equal(existsSync(join(repo, 'graft')), false);
});
