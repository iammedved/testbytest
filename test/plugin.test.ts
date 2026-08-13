import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const readJson = (path: string): Record<string, unknown> => JSON.parse(readFileSync(resolve(root, path), 'utf8'));

test('plugin declares the independent community identity without hooks', () => {
  const plugin = readJson('.codex-plugin/plugin.json');
  const ui = plugin.interface as Record<string, unknown>;

  assert.equal(plugin.name, 'codex-graft');
  assert.equal(plugin.version, '0.1.0');
  assert.equal((plugin.author as Record<string, unknown>).name, 'iammedved');
  assert.equal(ui.displayName, 'Graft Bridge for Codex — Community');
  assert.equal(ui.developerName, 'iammedved');
  assert.match(String(ui.longDescription), /unofficial|not affiliated/i);
  assert.match(String(ui.defaultPrompt), /\$codex-graft/);
  assert.ok(!('hooks' in plugin));
  assert.ok(!existsSync(resolve(root, 'hooks')));
});

test('plugin, package, and marketplace stay aligned and local', () => {
  const plugin = readJson('.codex-plugin/plugin.json');
  const pkg = readJson('package.json');
  const marketplace = readJson('.agents/plugins/marketplace.json');
  const entry = ((marketplace.plugins as Array<Record<string, unknown>>)[0]);
  const source = entry.source as Record<string, unknown>;

  assert.equal(pkg.version, plugin.version);
  assert.equal(pkg.license, 'MIT');
  assert.equal((pkg.repository as Record<string, unknown>).url, 'git+https://github.com/iammedved/testbytest.git');
  assert.equal(pkg.homepage, 'https://github.com/iammedved/testbytest#readme');
  assert.equal(source.source, 'local');
  assert.equal(source.path, './');
  assert.ok(
    existsSync(resolve(root, String(source.path), '.codex-plugin/plugin.json')),
    'marketplace source must resolve from the repository root to the plugin manifest',
  );
  assert.equal((entry.policy as Record<string, unknown>).installation, 'AVAILABLE');
  assert.equal((entry.policy as Record<string, unknown>).authentication, 'ON_INSTALL');
  assert.match(String(entry.category), /Developer Tools|Productivity/);
});

test('bundled MCP launches the package CLI locally without npx or network', () => {
  const config = readJson('.mcp.json');
  const server = (config.mcpServers as Record<string, Record<string, unknown>>)['codex-graft'];

  assert.ok(server);
  assert.equal(server.command, 'node');
  assert.deepEqual(server.args, ['./dist/cli.js', 'mcp']);
  assert.deepEqual(server.env_vars, ['GRAFT_ROOT', 'CODEX_GRAFT_CACHE_ROOT']);
  assert.equal(server.tool_timeout_sec, 30);
  assert.ok(!('timeout' in server), 'legacy MCP timeout field must not be used');
  assert.doesNotMatch(JSON.stringify(server), /\bnpx\b|https?:\/\//i);
});

test('published package includes every plugin runtime asset', () => {
  const pkg = readJson('package.json');
  const files = pkg.files as string[];

  for (const required of ['dist', '.codex-plugin', '.mcp.json', '.agents/plugins/marketplace.json', 'skills', 'scripts']) {
    assert.ok(files.includes(required), `package files must include ${required}`);
  }
});
