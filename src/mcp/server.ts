/**
 * Minimal MCP stdio server: newline-delimited JSON-RPC 2.0.
 * stdout carries protocol messages ONLY; diagnostics go to stderr.
 */
import { createInterface } from 'node:readline';
import { TOOLS, callTool, type ToolResult } from './tools.js';
import { mcpInstructions } from './instructions.js';
import { resolveMcpRoot } from './root.js';
import { buildUnconfiguredReceipt, type ReceiptTool } from '../codex/receipt.js';
import { configureExternalCacheRoot, resolveExternalCacheRoot } from '../context/external-cache.js';

const CODEX_RECEIPT_TOOLS = new Set<ReceiptTool>(['graft_codex_context', 'graft_codex_impact']);

function send(msg: object): void {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function reply(id: unknown, result: object): void {
  send({ jsonrpc: '2.0', id, result });
}

function replyError(id: unknown, code: number, message: string): void {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

/** Add structured content only when a future product tool explicitly supplies it. */
export function toolCallResponse(r: ToolResult): object {
  const result: { content: { type: string; text: string }[]; isError: boolean; structuredContent?: object } = {
    content: [{ type: 'text', text: r.text }], isError: r.isError,
  };
  if (r.structuredContent !== undefined) result.structuredContent = r.structuredContent;
  return result;
}

/**
 * `version` is threaded in from the CLI rather than read here: `readCurrentVersion`
 * resolves package.json relative to the calling module, and from `dist/mcp/` that
 * lookup misses. The caller already knows it.
 */
export function startMcpServer(explicitRoot?: string, dirOverride?: string, version = '0'): void {
  // MCP is a single-purpose process. Without an explicit graph --dir, activate
  // the external per-repository cache for every nested workspace operation.
  configureExternalCacheRoot(dirOverride === undefined ? resolveExternalCacheRoot() : undefined);
  // Explicit CLI input is authoritative.  An invalid explicit path is a soft
  // no-root state; it must never fall through to env or process.cwd().
  const fixedRoot = explicitRoot !== undefined;
  let root = fixedRoot ? resolveMcpRoot(explicitRoot) : resolveMcpRoot(process.env.GRAFT_ROOT);
  let rootsNegotiated = false;
  let rootsGeneration = 0;
  const requestRoots = (): void => {
    if (fixedRoot || !rootsNegotiated) return;
    const generation = ++rootsGeneration;
    send({ jsonrpc: '2.0', id: `graft-roots-${generation}`, method: 'roots/list', params: {} });
  };
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const text = line.trim();
    if (!text) return;
    let msg: { id?: unknown; method?: string; params?: Record<string, any>; result?: { roots?: Array<{ uri?: unknown }> } };
    try {
      msg = JSON.parse(text);
    } catch {
      replyError(null, -32700, 'parse error');
      return;
    }
    const { id, method, params } = msg;
    const isNotification = id === undefined;
    switch (method) {
      case 'initialize':
        rootsNegotiated = params?.capabilities?.roots !== undefined;
        reply(id, {
          protocolVersion: params?.protocolVersion ?? '2024-11-05',
          capabilities: { tools: {}, roots: {} },
          serverInfo: { name: 'graft', version },
          // The one channel that survives tool deferral — see ./instructions.ts.
          instructions: mcpInstructions(),
        });
        return;
      case 'notifications/initialized':
        // A roots-capable host may now supply roots/list; never request before initialization.
        requestRoots();
        return;
      case 'roots/list_changed':
      case 'notifications/roots/list_changed':
        requestRoots();
        return;
      case 'notifications/cancelled':
        return; // notifications get no response
      case 'ping':
        if (!isNotification) reply(id, {});
        return;
      case 'tools/list':
        if (!isNotification) {
          reply(id, { tools: TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) });
        }
        return;
      case 'tools/call': {
        if (isNotification) return;
        const name = String(params?.name ?? '');
        const args = (params?.arguments ?? {}) as Record<string, unknown>;
        // Async because a tool call may rebuild the graph first (see
        // graph/refresh.ts). `callTool` absorbs its own errors, so the only thing
        // that can reject here is a bug — surface it as a JSON-RPC error rather
        // than an unhandled rejection that kills the server.
        if (!root) {
          const text = 'no valid MCP repository root is configured';
          const tool = CODEX_RECEIPT_TOOLS.has(name as ReceiptTool) ? name as ReceiptTool : undefined;
          reply(id, toolCallResponse({ text, isError: true, ...(tool ? { structuredContent: buildUnconfiguredReceipt(tool, text) } : {}) }));
          return;
        }
        callTool(root, name, args, dirOverride).then(
          (r) => reply(id, toolCallResponse(r)),
          (err) => replyError(id, -32603, err instanceof Error ? err.message : String(err)),
        );
        return;
      }
      default:
        if (!method && typeof id === 'string' && /^graft-roots-(\d+)$/.test(id) && !fixedRoot) {
          const generation = Number(id.slice('graft-roots-'.length));
          // Hosts may answer after a later list_changed.  A stale or malformed
          // response is ignored so the last known-good root stays usable.
          if (generation !== rootsGeneration) return;
          const roots = msg.result?.roots ?? [];
          for (const item of roots) { const next = resolveMcpRoot(item.uri); if (next) { root = next; break; } }
          return;
        }
        if (!isNotification) replyError(id, -32601, `method not found: ${method}`);
    }
  });
  process.stdin.on('end', () => process.exit(0));
}
