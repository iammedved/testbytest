import { lstat, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const PACKAGE_NAME = '@iammedved/codex-graft';
const PLUGIN_NAME = 'codex-graft';
const PRODUCT_VERSION = '0.1.1';
const DISPLAY_NAME = 'Graft Bridge for Codex — Community';
const AGENT_DISPLAY_NAME = 'Graft Bridge for Codex - Community';

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function closedKeys(value, keys, label, errors) {
  if (!isRecord(value)) {
    errors.push(`${label} must be an object`);
    return false;
  }
  for (const key of Object.keys(value)) if (!keys.includes(key)) errors.push(`${label} has unsupported key ${key}`);
  return true;
}

async function readJson(root, relative, errors) {
  try {
    return JSON.parse(await readFile(resolve(root, relative), 'utf8'));
  } catch (error) {
    errors.push(`${relative} must be valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function parseClosedAgentYaml(text) {
  const lines = text.replaceAll('\r\n', '\n').split('\n').filter((line) => line.length > 0);
  if (lines[0] !== 'interface:') throw new Error('expected interface mapping');
  const interfaceValue = {};
  for (const line of lines.slice(1)) {
    const match = /^  ([a-z_]+): "([^"\\]*)"$/.exec(line);
    if (!match || Object.hasOwn(interfaceValue, match[1])) throw new Error('expected a closed, quoted interface mapping');
    interfaceValue[match[1]] = match[2];
  }
  return { interface: interfaceValue };
}

async function readAgentYaml(root, relative, errors) {
  try {
    return parseClosedAgentYaml(await readFile(resolve(root, relative), 'utf8'));
  } catch (error) {
    errors.push(`${relative} must be valid YAML: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

async function readSkillFrontmatter(root, errors) {
  const relative = 'skills/codex-graft/SKILL.md';
  try {
    const text = await readFile(resolve(root, relative), 'utf8');
    const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
    if (!match) throw new Error('missing YAML frontmatter');
    const fields = {};
    for (const line of match[1].split(/\r?\n/)) {
      const field = /^([a-z_]+): (.+)$/.exec(line);
      if (!field || Object.hasOwn(fields, field[1])) throw new Error('expected a closed top-level frontmatter mapping');
      fields[field[1]] = field[2];
    }
    return fields;
  } catch (error) {
    errors.push(`${relative} must have valid YAML frontmatter: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

const semver = /^\d+\.\d+\.\d+$/;
const requiredPackagedFiles = [
  'scripts/windows/validate-codex-toml.mjs',
  'scripts/windows/Start-CodexGraftMcp.ps1',
  'scripts/windows/Configure-CodexGraftProject.ps1',
  'scripts/benchmark/cli.mjs',
  'scripts/benchmark/schema.mjs',
  'scripts/benchmark/evaluate.mjs',
  'scripts/benchmark/example-suite.json',
];

export async function validateCodexPackage(rootPath = process.cwd()) {
  const root = resolve(rootPath);
  const errors = [];
  const pkg = await readJson(root, 'package.json', errors);
  const plugin = await readJson(root, '.codex-plugin/plugin.json', errors);
  const mcp = await readJson(root, '.mcp.json', errors);
  const marketplace = await readJson(root, '.agents/plugins/marketplace.json', errors);
  const agent = await readAgentYaml(root, 'skills/codex-graft/agents/openai.yaml', errors);
  const skill = await readSkillFrontmatter(root, errors);

  if (closedKeys(pkg, ['name', 'version', 'description', 'keywords', 'license', 'repository', 'homepage', 'bugs', 'publishConfig', 'type', 'main', 'types', 'exports', 'bin', 'files', 'scripts', 'engines', 'dependencies', 'devDependencies'], 'package.json', errors)) {
    if (pkg.name !== PACKAGE_NAME) errors.push('package.json name must be @iammedved/codex-graft');
    if (typeof pkg.version !== 'string' || !semver.test(pkg.version)) errors.push('package.json version must be exact MAJOR.MINOR.PATCH');
    else if (pkg.version !== PRODUCT_VERSION) errors.push(`package.json version must be ${PRODUCT_VERSION}`);
    for (const path of ['scripts', '.codex-plugin', '.mcp.json', '.agents/plugins/marketplace.json', 'skills']) {
      if (!Array.isArray(pkg.files) || !pkg.files.includes(path)) errors.push(`package.json files must include ${path}`);
    }
    if (pkg.dependencies?.['smol-toml'] !== '1.7.1') errors.push('package.json dependencies.smol-toml must be exact 1.7.1');
    for (const relative of requiredPackagedFiles) {
      try { const entry = await lstat(resolve(root, relative)); if (!entry.isFile() || entry.isSymbolicLink()) throw new Error('not a regular file'); } catch { errors.push(`${relative} must be a regular packaged file`); }
    }
  }

  if (closedKeys(plugin, ['name', 'version', 'description', 'author', 'license', 'homepage', 'repository', 'skills', 'interface', 'mcpServers'], '.codex-plugin/plugin.json', errors)) {
    if (plugin.name !== PLUGIN_NAME) errors.push('.codex-plugin/plugin.json name must be codex-graft');
    if (plugin.version !== pkg?.version) errors.push('.codex-plugin/plugin.json version must match package.json');
    if (!isRecord(plugin.author) || plugin.author.name !== 'iammedved') errors.push('.codex-plugin/plugin.json author must be iammedved');
    if (plugin.skills !== './skills/' || plugin.mcpServers !== './.mcp.json') errors.push('.codex-plugin/plugin.json must reference bundled skills and MCP config');
    if (!isRecord(plugin.interface) || plugin.interface.displayName !== DISPLAY_NAME || plugin.interface.developerName !== 'iammedved' || typeof plugin.interface.defaultPrompt !== 'string' || !plugin.interface.defaultPrompt.includes('$codex-graft')) errors.push('.codex-plugin/plugin.json interface contract is invalid');
  }

  if (closedKeys(mcp, ['mcpServers'], '.mcp.json', errors) && closedKeys(mcp.mcpServers, [PLUGIN_NAME], '.mcp.json mcpServers', errors)) {
    const server = mcp.mcpServers?.[PLUGIN_NAME];
    if (closedKeys(server, ['command', 'args', 'cwd', 'env_vars', 'tool_timeout_sec'], '.mcp.json mcpServers.codex-graft', errors)) {
      if (server.command !== 'node') errors.push('.mcp.json command must be node');
      if (JSON.stringify(server.args) !== JSON.stringify(['./dist/cli.js', 'mcp'])) errors.push('.mcp.json args must launch the bundled CLI');
      if (server.cwd !== '.' || JSON.stringify(server.env_vars) !== JSON.stringify(['GRAFT_ROOT', 'CODEX_GRAFT_CACHE_ROOT']) || server.tool_timeout_sec !== 30) errors.push('.mcp.json server contract is invalid');
    }
  }

  if (closedKeys(marketplace, ['name', 'interface', 'plugins'], '.agents/plugins/marketplace.json', errors)) {
    const entry = Array.isArray(marketplace.plugins) && marketplace.plugins.length === 1 ? marketplace.plugins[0] : null;
    if (!isRecord(entry) || !closedKeys(entry, ['name', 'source', 'policy', 'category'], '.agents/plugins/marketplace.json plugin', errors) || entry.name !== PLUGIN_NAME || !isRecord(entry.source) || entry.source.source !== 'local' || entry.source.path !== './' || !isRecord(entry.policy) || entry.policy.installation !== 'AVAILABLE' || entry.policy.authentication !== 'ON_INSTALL') errors.push('.agents/plugins/marketplace.json plugin contract is invalid');
  }

  if (closedKeys(agent, ['interface'], 'skills/codex-graft/agents/openai.yaml', errors)) {
    const interfaceValue = agent.interface;
    if (!closedKeys(interfaceValue, ['display_name', 'short_description', 'default_prompt'], 'skills/codex-graft/agents/openai.yaml interface', errors) || interfaceValue.display_name !== AGENT_DISPLAY_NAME || typeof interfaceValue.default_prompt !== 'string' || !interfaceValue.default_prompt.includes('$codex-graft')) errors.push('skills/codex-graft/agents/openai.yaml interface contract is invalid');
  }

  if (!isRecord(skill) || skill.name !== PLUGIN_NAME || typeof skill.description !== 'string') errors.push('skills/codex-graft/SKILL.md frontmatter contract is invalid');
  return errors;
}

if (import.meta.main) {
  const errors = await validateCodexPackage(process.argv[2] ?? process.cwd());
  if (errors.length) {
    for (const error of errors) console.error(error);
    process.exitCode = 1;
  }
}
