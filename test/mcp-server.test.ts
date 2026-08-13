import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { toolCallResponse } from '../src/mcp/server.js';
import { resolveMcpRoot } from '../src/mcp/root.js';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { externalContextDirFor } from '../src/context/external-cache.js';

test('MCP response preserves legacy shape unless structuredContent is defined', () => {
  assert.deepEqual(toolCallResponse({ text: 'legacy', isError: false }), { content: [{ type: 'text', text: 'legacy' }], isError: false });
  assert.deepEqual(toolCallResponse({ text: 'next', isError: false, structuredContent: { receipt: 1 } }), { content: [{ type: 'text', text: 'next' }], isError: false, structuredContent: { receipt: 1 } });
});

test('MCP root accepts local native absolute paths and rejects relative or hostile input', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-root-'));
  assert.equal(resolveMcpRoot(root), root);
  assert.equal(resolveMcpRoot(pathToFileURL(root).href), root);
  assert.equal(resolveMcpRoot('relative/path'), null);
  assert.equal(resolveMcpRoot(`${root}/foo..bar`), null, 'non-existent is still rejected without treating dots as traversal');
  assert.equal(resolveMcpRoot('file:///tmp/%2fescape'), null);
  assert.equal(resolveMcpRoot('\\\\server\\share'), null);
  assert.equal(resolveMcpRoot('//server/share'), null);
  assert.equal(resolveMcpRoot('C:/not-a-real-directory'), null);
});

async function rpc(messages: object[], dir: string, expected: number): Promise<any[]> {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'mcp', dir], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, CODEX_GRAFT_CACHE_ROOT: mkdtempSync(join(tmpdir(), 'graft-mcp-cache-')) },
  });
  const responses: any[] = [];
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) responses.push(JSON.parse(line));
    }
  });
  for (const m of messages) child.stdin.write(`${JSON.stringify(m)}\n`);
  const deadline = Date.now() + 15000;
  while (responses.length < expected && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  child.kill();
  await once(child, 'exit').catch(() => {});
  return responses;
}

test('rootless Codex tools return configuration receipts over stdio', async () => {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'mcp'], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, GRAFT_ROOT: '', CODEX_GRAFT_CACHE_ROOT: mkdtempSync(join(tmpdir(), 'graft-mcp-cache-')) },
  });
  const messages: any[] = [];
  let buffer = '';
  child.stdout.on('data', (chunk) => {
    buffer += String(chunk);
    for (let end; (end = buffer.indexOf('\n')) >= 0;) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      if (line) messages.push(JSON.parse(line));
    }
  });
  const send = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`);
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'graft_codex_context', arguments: { query: 'authentication' } } });
  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'graft_codex_impact', arguments: { target: 'authenticate' } } });
  const deadline = Date.now() + 3000;
  while (messages.filter((message) => message.id === 2 || message.id === 3).length < 2 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
  try {
    for (const id of [2, 3]) {
      const result = messages.find((message) => message.id === id)?.result;
      assert.equal(result.isError, true);
      assert.equal(result.structuredContent.schemaVersion, 1);
      assert.equal(result.structuredContent.repository.identity, 'unavailable');
      assert.equal(result.structuredContent.graph.freshness, 'missing');
      assert.equal(JSON.stringify(result.structuredContent).includes('graft-mcp'), false);
    }
  } finally {
    child.kill();
    await once(child, 'exit').catch(() => {});
  }
});

test('initialize → tools/list → tools/call round-trip', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'graft-mcpsrv-'));
  const rs = await rpc(
    [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'graft_trace_calls', arguments: { symbol: 'x.ts', depth: 2 } } },
    ],
    dir,
    3,
  );
  assert.equal(rs.length, 3);
  const init = rs.find((r) => r.id === 1);
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.ok(init.result.capabilities.tools);
  assert.equal(init.result.serverInfo.name, 'graft');
  const list = rs.find((r) => r.id === 2);
  assert.deepEqual(list.result.tools.map((t: any) => t.name), [
    'graft_find_code',
    'graft_file_api',
    'graft_check_freshness',
    'graft_trace_calls',
    'graft_find_all',
    'graft_repo_map',
    'graft_codex_context',
    'graft_codex_impact',
  ]);
  const call = rs.find((r) => r.id === 3);
  assert.equal(call.result.isError, true); // unbuilt repo → soft error content
  assert.match(call.result.content[0].text, /graft build/);
});

test('initialize carries instructions — the layer that survives tool deferral', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'graft-mcpsrv-instr-'));
  const rs = await rpc(
    [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } } }],
    dir,
    1,
  );
  const { instructions, serverInfo } = rs[0].result;
  assert.equal(typeof instructions, 'string');
  // A host that defers graft's schemas shows the model six bare names and nothing
  // else, so this string has to carry both the pitch and the recovery instruction.
  assert.match(instructions, /ONE lookup/, 'tells the agent to batch the schema fetch');
  assert.match(instructions, /select:mcp__graft__graft_find_code,/, 'gives a copy-pasteable query');
  for (const t of ['graft_find_code', 'graft_find_all', 'graft_trace_calls', 'graft_file_api', 'graft_repo_map']) {
    assert.ok(instructions.includes(t), `names ${t}`);
  }
  // Observed sibling servers sit at 660–984 chars; nothing proves a longer one
  // survives un-truncated, so hold the line here rather than discover it later.
  assert.ok(instructions.length < 1000, `instructions must stay under 1000 chars, got ${instructions.length}`);
  assert.match(serverInfo.version, /^\d+\.\d+\.\d+$/, 'real version, not the old hardcoded 0');
});

test('unknown method returns -32601', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'graft-mcpsrv2-'));
  const rs = await rpc([{ jsonrpc: '2.0', id: 9, method: 'resources/list' }], dir, 1);
  assert.equal(rs[0].error.code, -32601);
});

test('roots/list starts only after initialized and each list_changed gets a newer request id', async () => {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'mcp'], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, CODEX_GRAFT_CACHE_ROOT: mkdtempSync(join(tmpdir(), 'graft-mcp-cache-')) },
  });
  const messages: any[] = []; let buffer = '';
  child.stdout.on('data', (chunk) => {
    buffer += String(chunk);
    for (let end; (end = buffer.indexOf('\n')) >= 0;) { const line = buffer.slice(0, end).trim(); buffer = buffer.slice(end + 1); if (line) messages.push(JSON.parse(line)); }
  });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: { roots: {} }, clientInfo: { name: 't', version: '0' } } }) + '\n');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(messages.some((m) => m.method === 'roots/list'), false, 'must not request roots before initialized');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'roots/list_changed' }) + '\n');
  const deadline = Date.now() + 3000;
  while (messages.filter((m) => m.method === 'roots/list').length < 2 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
  const ids = messages.filter((m) => m.method === 'roots/list').map((m) => m.id);
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
  child.kill(); await once(child, 'exit').catch(() => {});
});

test('roots responses adopt only the newest valid root, preserve it on malformed replies, and explicit roots ignore env', async () => {
  const bare = mkdtempSync(join(tmpdir(), 'graft-mcp-bare-'));
  const built = mkdtempSync(join(tmpdir(), 'graft-mcp-built-'));
  const cacheRoot = mkdtempSync(join(tmpdir(), 'graft-mcp-cache-'));
  mkdirSync(join(built, 'src')); writeFileSync(join(built, 'src', 'math.ts'), 'export function add() { return 1; }\n');
  execFileSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', '--dir', externalContextDirFor(built, { cacheRoot }), 'build', built], { stdio: 'pipe' });
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'mcp'], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, GRAFT_ROOT: bare, CODEX_GRAFT_CACHE_ROOT: cacheRoot } });
  const messages: any[] = []; let buffer = '';
  child.stdout.on('data', (chunk) => { buffer += String(chunk); for (let end; (end = buffer.indexOf('\n')) >= 0;) { const line = buffer.slice(0, end).trim(); buffer = buffer.slice(end + 1); if (line) messages.push(JSON.parse(line)); } });
  const send = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const waitFor = async (predicate: () => boolean) => { const deadline = Date.now() + 4000; while (!predicate() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20)); assert.ok(predicate(), 'timed out waiting for MCP message'); };
  try {
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: { roots: {} }, clientInfo: { name: 't', version: '0' } } });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    await waitFor(() => messages.some((m) => m.method === 'roots/list'));
    const first = messages.find((m) => m.method === 'roots/list').id;
    send({ jsonrpc: '2.0', id: first, result: { roots: [{ uri: 'https://invalid.example/' }, { uri: pathToFileURL(built).href }] } });
    send({ jsonrpc: '2.0', method: 'roots/list_changed' }); send({ jsonrpc: '2.0', method: 'roots/list_changed' });
    await waitFor(() => messages.filter((m) => m.method === 'roots/list').length === 3);
    const ids = messages.filter((m) => m.method === 'roots/list').map((m) => m.id);
    send({ jsonrpc: '2.0', id: ids[2], result: { roots: [{ uri: pathToFileURL(built).href }] } });
    send({ jsonrpc: '2.0', id: ids[1], result: { roots: [{ uri: pathToFileURL(bare).href }] } });
    send({ jsonrpc: '2.0', method: 'roots/list_changed' }); await waitFor(() => messages.filter((m) => m.method === 'roots/list').length === 4);
    send({ jsonrpc: '2.0', id: messages.filter((m) => m.method === 'roots/list')[3].id, result: { roots: [{ uri: 'file:///tmp/%2fescape' }] } });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'graft_trace_calls', arguments: { symbol: 'add' } } });
    await waitFor(() => messages.some((m) => m.id === 2));
    assert.equal(messages.find((m) => m.id === 2).result.isError, false, 'valid newest root survives stale and malformed replies');
  } finally {
    child.kill(); await once(child, 'exit').catch(() => {});
  }

  const explicit = await rpc([{ jsonrpc: '2.0', id: 9, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: { roots: {} }, clientInfo: { name: 't', version: '0' } } }, { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'graft_trace_calls', arguments: { symbol: 'add' } } }], built, 2);
  assert.equal(explicit.find((m) => m.id === 10).result.isError, false, 'explicit CLI root remains authoritative');
});

test('MCP builds into one opaque external namespace and leaves the repository clean', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'graft-mcp-external-repo-'));
  const cacheRoot = mkdtempSync(join(tmpdir(), 'graft-mcp-external-cache-'));
  mkdirSync(join(repo, 'src'));
  writeFileSync(join(repo, 'src', 'auth.ts'), 'export function authenticate(token: string) { return token.length > 0; }\n');
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'mcp', repo], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, CODEX_GRAFT_CACHE_ROOT: cacheRoot },
  });
  const messages: any[] = [];
  let buffer = '';
  child.stdout.on('data', (chunk) => {
    buffer += String(chunk);
    for (let end; (end = buffer.indexOf('\n')) >= 0;) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      if (line) messages.push(JSON.parse(line));
    }
  });
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } } })}\n`);
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'graft_codex_context', arguments: { query: 'authentication' } } })}\n`);
  const deadline = Date.now() + 15000;
  while (!messages.some((message) => message.id === 2) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
  try {
    assert.equal(messages.find((message) => message.id === 2)?.result?.isError, false);
    const entries = readdirSync(cacheRoot);
    assert.equal(entries.length, 1);
    assert.match(entries[0], /^[a-f0-9]{64}$/);
    assert.equal(existsSync(join(cacheRoot, entries[0], '.graph', 'wiring.json')), true);
    assert.equal(existsSync(join(repo, 'graft')), false);
  } finally {
    child.kill();
    await once(child, 'exit').catch(() => {});
  }
});

test('MCP initializes an external multi-repository workspace without a parent mega-graph', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'graft-mcp-external-workspace-'));
  const cacheRoot = mkdtempSync(join(tmpdir(), 'graft-mcp-external-workspace-cache-'));
  for (const [child, source] of [['api', 'export function authenticate() { return true; }\n'], ['web', 'export function renderLogin() { return "login"; }\n']] as const) {
    mkdirSync(join(workspace, child, '.git'), { recursive: true });
    mkdirSync(join(workspace, child, 'src'));
    writeFileSync(join(workspace, child, 'src', `${child}.ts`), source);
  }
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'mcp', workspace], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, CODEX_GRAFT_CACHE_ROOT: cacheRoot },
  });
  const messages: any[] = [];
  let buffer = '';
  child.stdout.on('data', (chunk) => { buffer += String(chunk); for (let end; (end = buffer.indexOf('\n')) >= 0;) { const line = buffer.slice(0, end).trim(); buffer = buffer.slice(end + 1); if (line) messages.push(JSON.parse(line)); } });
  try {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } } })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'graft_find_code', arguments: { query: 'authentication' } } })}\n`);
    const deadline = Date.now() + 15000;
    while (!messages.some((message) => message.id === 2) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(messages.find((message) => message.id === 2)?.result?.isError, false);
    const entries = readdirSync(cacheRoot);
    assert.equal(entries.length, 3, 'parent workspace index plus two isolated child graphs');
    const parentDir = externalContextDirFor(workspace, { cacheRoot });
    assert.equal(existsSync(join(parentDir, 'workspace.json')), true);
    assert.equal(existsSync(join(parentDir, '.graph', 'wiring.json')), false);
    for (const childName of ['api', 'web']) assert.equal(existsSync(join(externalContextDirFor(join(workspace, childName), { cacheRoot }), '.graph', 'wiring.json')), true);
    assert.equal(existsSync(join(workspace, 'graft')), false);
  } finally {
    child.kill();
    await once(child, 'exit').catch(() => {});
  }
});
