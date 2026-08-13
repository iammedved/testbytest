import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Graft } from "../engine.js";
import { formatAsk } from "../ask/ask.js";
import { buildContextReceipt, buildErrorReceipt, type GraphFreshness } from "./receipt.js";
import { readWorkspace } from "../graph/workspace.js";

export interface ContextArgs { query: string; scope?: string; limit: number; maxChars: number; }
const integer = (v: unknown, min: number, max: number): number | null => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
/** A scope is a canonical, relative POSIX path: no traversal or ambiguous separators. */
export function isCanonicalScope(value: unknown): value is string {
  if (typeof value !== "string" || Array.from(value).length === 0 || Array.from(value).length > 240) return false;
  if (/[\\\u0000-\u001f\u007f]/.test(value) || value.startsWith("/") || value.endsWith("/") || value.includes("//") || /^[a-z]:/i.test(value)) return false;
  return value.split("/").every((part) => part !== "." && part !== "..");
}
export function validateContextArgs(args: Record<string, unknown>): ContextArgs | { error: string } {
  for (const key of Object.keys(args)) if (!["query", "scope", "limit", "max_chars"].includes(key)) return { error: `unknown argument: ${key}` };
  const query = typeof args.query === "string" ? args.query.trim() : "";
  if (!query || query.length > 240) return { error: "graft_codex_context requires a trimmed query up to 240 characters" };
  const limit = args.limit === undefined ? 6 : integer(args.limit, 1, 12);
  const maxChars = args.max_chars === undefined ? 6000 : integer(args.max_chars, 1000, 12000);
  if (limit === null) return { error: "limit must be an integer from 1 to 12" };
  if (maxChars === null) return { error: "max_chars must be an integer from 1000 to 12000" };
  if (args.scope !== undefined && !isCanonicalScope(args.scope)) return { error: "scope must be a canonical repo-relative path" };
  return args.scope === undefined ? { query, limit, maxChars } : { query, scope: args.scope as string, limit, maxChars };
}
export function clipCodePoints(text: string, max: number): string { return Array.from(text).slice(0, max).join(""); }
export function selectCodexRoot(root: string, scope: string | undefined, dirOverride?: string): { root: string; scope?: string; prefix: string; dirOverride?: string } | { error: string } {
  const workspace = readWorkspace(root, dirOverride);
  if (!workspace) return { root, scope, prefix: "", dirOverride };
  if (!scope) return { error: "workspace context requires an explicit child scope; select a child scope" };
  const [child, ...rest] = scope.split("/");
  if (!workspace.children.includes(child)) return { error: "workspace context requires an explicit child scope; select a child scope" };
  return { root: join(root, child), scope: rest.join("/") || undefined, prefix: `${child}/` };
}
function wholeBlocks(blocks: string[], maxChars: number, prefix: string): { text: string; returned: string[] } {
  const kept: string[] = []; let used = Array.from(prefix).length;
  for (const block of blocks) {
    const extra = (kept.length ? 2 : 0) + Array.from(block).length;
    if (used + extra > maxChars) break;
    kept.push(block); used += extra;
  }
  return { text: `${prefix}${kept.join("\n\n")}`, returned: kept };
}
function baseline(root: string, paths: string[]): number {
  let n = 0; for (const path of new Set(paths)) { try { n += Array.from(readFileSync(join(root, path), "utf8")).length; } catch {} } return n;
}
export function codexContext(root: string, args: ContextArgs, freshness: GraphFreshness, prefix = "", dirOverride?: string) {
  let receiptRoot = root;
  try {
  const routed = selectCodexRoot(root, args.scope, dirOverride); if ("error" in routed) { const text = `${prefix}${routed.error}`; return { text, isError: true, structuredContent: buildErrorReceipt(root, "graft_codex_context", freshness, text) }; }
  receiptRoot = routed.root;
  const rawResult = new Graft({ contextDir: routed.dirOverride }).ask(routed.root, args.query, { limit: args.limit, source: true, in: routed.scope });
  const result = routed.prefix ? { ...rawResult, hits: rawResult.hits.map((hit) => ({ ...hit, pointer: `${routed.prefix}${hit.pointer}` })) } : rawResult;
  const blocks = result.hits.map((hit) => formatAsk({ ...result, hits: [hit] }).trim());
  const clipped = wholeBlocks(blocks, args.maxChars, prefix);
  const returned = clipped.returned.length;
  const selected = blocks.length;
  const omitted = selected - returned;
  return { text: clipped.text || "no evidence block fits within max_chars", isError: false, structuredContent: buildContextReceipt({ tool: "graft_codex_context", repositoryRoot: routed.root, freshness, evidence: { selected, returned, omitted }, truncation: { applied: omitted > 0, reason: omitted > 0 ? "budget" : "none" }, baselineCharacters: baseline(routed.root, rawResult.hits.slice(0, returned).map((hit) => hit.pointer.split(":")[0])), outputCharacters: Array.from(clipped.text || "no evidence block fits within max_chars").length }) };
  } catch (error) {
    const text = `${prefix}${error instanceof Error ? error.message : String(error)}`;
    return { text, isError: true, structuredContent: buildErrorReceipt(receiptRoot, "graft_codex_context", freshness, text) };
  }
}
