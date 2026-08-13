import assert from 'node:assert/strict';
import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { validateCodexPackage } from '../scripts/validate-codex-package.mjs';

async function makePackage(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'codex-graft-package-'));
  await mkdir(join(root, '.codex-plugin'), { recursive: true });
  await mkdir(join(root, '.agents', 'plugins'), { recursive: true });
  await mkdir(join(root, 'skills', 'codex-graft', 'agents'), { recursive: true });
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version: '0.1.1', files: ['scripts', '.codex-plugin', '.mcp.json', '.agents/plugins/marketplace.json', 'skills'], dependencies: { 'smol-toml': '1.7.1' } }));
  await mkdir(join(root, 'scripts', 'windows'), { recursive: true });
  await mkdir(join(root, 'scripts', 'benchmark'), { recursive: true });
  for (const relative of [
    'scripts/windows/validate-codex-toml.mjs',
    'scripts/windows/Start-CodexGraftMcp.ps1',
    'scripts/windows/Configure-CodexGraftProject.ps1',
    'scripts/benchmark/cli.mjs',
    'scripts/benchmark/schema.mjs',
    'scripts/benchmark/evaluate.mjs',
    'scripts/benchmark/example-suite.json',
  ]) await copyFile(resolve(relative), join(root, relative));
  await writeFile(join(root, '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'codex-graft', version: '0.1.1', author: { name: 'iammedved' }, skills: './skills/', mcpServers: './.mcp.json', interface: { displayName: 'Graft Bridge for Codex — Community', developerName: 'iammedved', defaultPrompt: 'Use $codex-graft' } }));
  await writeFile(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { 'codex-graft': { command: 'node', args: ['./dist/cli.js', 'mcp'], cwd: '.', env_vars: ['GRAFT_ROOT', 'CODEX_GRAFT_CACHE_ROOT'], tool_timeout_sec: 30 } } }));
  await writeFile(join(root, '.agents', 'plugins', 'marketplace.json'), JSON.stringify({ plugins: [{ name: 'codex-graft', source: { source: 'local', path: './' }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' } }] }));
  await writeFile(join(root, 'skills', 'codex-graft', 'SKILL.md'), '---\nname: codex-graft\ndescription: Cross-file navigation\n---\n');
  await writeFile(join(root, 'skills', 'codex-graft', 'agents', 'openai.yaml'), 'interface:\n  display_name: "Graft Bridge for Codex - Community"\n  short_description: "Local graph"\n  default_prompt: "Use $codex-graft"\n');
  return root;
}

test('package validator accepts the closed Codex package contract', async () => {
  assert.deepEqual(await validateCodexPackage(await makePackage()), []);
});

test('package validator rejects malformed plugin JSON and malformed agent YAML', async () => {
  const root = await makePackage();
  await writeFile(join(root, '.codex-plugin', 'plugin.json'), '{not json');
  await writeFile(join(root, 'skills', 'codex-graft', 'agents', 'openai.yaml'), 'display_name: [');
  const errors = await validateCodexPackage(root);
  assert.ok(errors.some((error) => error.includes('.codex-plugin/plugin.json')));
  assert.ok(errors.some((error) => error.includes('openai.yaml')));
});

test('package validator rejects a widened MCP command contract', async () => {
  const root = await makePackage();
  await writeFile(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { 'codex-graft': { command: 'npx', args: ['@iammedved/codex-graft'], env_vars: ['GRAFT_ROOT'], tool_timeout_sec: 30 } } }));
  const errors = await validateCodexPackage(root);
  assert.ok(errors.some((error) => error.includes('.mcp.json command')));
});

test('package validator rejects a matching package and plugin version other than 0.1.1', async () => {
  const root = await makePackage();
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const plugin = JSON.parse(await readFile(join(root, '.codex-plugin', 'plugin.json'), 'utf8'));
  pkg.version = '9.9.9';
  plugin.version = '9.9.9';
  await writeFile(join(root, 'package.json'), JSON.stringify(pkg));
  await writeFile(join(root, '.codex-plugin', 'plugin.json'), JSON.stringify(plugin));
  assert.ok((await validateCodexPackage(root)).some((error) => error.includes('0.1.1')));
});

test('package validator requires exact TOML dependency and helper', async () => {
  const root = await makePackage();
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version: '0.1.1', files: ['scripts', '.codex-plugin', '.mcp.json', '.agents/plugins/marketplace.json', 'skills'], dependencies: { 'smol-toml': '^1.7.1' } }));
  assert.ok((await validateCodexPackage(root)).some(error => error.includes('dependencies.smol-toml')));
  await rm(join(root, 'scripts', 'windows', 'validate-codex-toml.mjs'));
  assert.ok((await validateCodexPackage(root)).some(error => error.includes('validate-codex-toml')));
});

test('package validator requires every stable bridge and benchmark artifact', async () => {
  const required = [
    'scripts/windows/Start-CodexGraftMcp.ps1',
    'scripts/windows/Configure-CodexGraftProject.ps1',
    'scripts/benchmark/cli.mjs',
    'scripts/benchmark/schema.mjs',
    'scripts/benchmark/evaluate.mjs',
    'scripts/benchmark/example-suite.json',
  ];
  for (const relative of required) {
    const root = await makePackage();
    await rm(join(root, relative));
    assert.ok((await validateCodexPackage(root)).some((error) => error.includes(relative)), relative);
  }
});

test('packaged validator runs without repository node_modules', async () => {
  const root = await makePackage();
  await mkdir(join(root, 'scripts'), { recursive: true });
  await copyFile(resolve('scripts/validate-codex-package.mjs'), join(root, 'scripts/validate-codex-package.mjs'));
  const proc = spawn(process.execPath, [join(root, 'scripts/validate-codex-package.mjs'), root], { cwd: root });
  await once(proc, 'close');
  assert.equal(proc.exitCode, 0);
});
