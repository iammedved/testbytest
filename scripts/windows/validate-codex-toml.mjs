import { parse } from 'smol-toml';

const MAX_BYTES = 1024 * 1024;
let text = '';
let bytes = 0;
process.stdin.setEncoding('utf8');

try {
  for await (const chunk of process.stdin) {
    bytes += Buffer.byteLength(chunk, 'utf8');
    if (bytes > MAX_BYTES) throw new Error('bounded rejection');
    text += chunk;
  }
  const document = parse(text);
  const servers = document?.mcp_servers;
  const server = servers && typeof servers === 'object' && !Array.isArray(servers)
    ? servers['codex-graft']
    : undefined;
  if (server !== undefined) {
    if (server === null || typeof server !== 'object' || Array.isArray(server)) throw new Error('bounded rejection');
    const allowed = new Set(['command', 'args', 'cwd', 'required', 'tool_timeout_sec', 'env']);
    if (Object.keys(server).some((key) => !allowed.has(key))) throw new Error('bounded rejection');
    if (server.env !== undefined) {
      if (server.env === null || typeof server.env !== 'object' || Array.isArray(server.env)) throw new Error('bounded rejection');
      if (Object.keys(server.env).some((key) => key !== 'CODEX_GRAFT_CACHE_ROOT')) throw new Error('bounded rejection');
    }
  }
  process.stdout.write('OK\n');
} catch {
  process.stderr.write('Invalid TOML configuration\n');
  process.exitCode = 2;
}
