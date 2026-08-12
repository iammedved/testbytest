import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Graft } from "../engine.js";
import { formatAsk } from "../ask/ask.js";
import { buildContextReceipt, type GraphFreshness } from "./receipt.js";

export interface ContextArgs { query: string; scope?: string; limit: number; maxChars: number; }
const integer = (v: unknown, min: number, max: number): number | null => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
export function validateContextArgs(args: Record<string, unknown>): ContextArgs | { error: string } {
  const query = typeof args.query === "string" ? args.query.trim() : "";
  if (!query || query.length > 240) return { error: "graft_codex_context requires a trimmed query up to 240 characters" };
  const limit = args.limit === undefined ? 6 : integer(args.limit, 1, 12);
  const maxChars = args.max_chars === undefined ? 6000 : integer(args.max_chars, 1000, 12000);
  if (limit === null) return { error: "limit must be an integer from 1 to 12" };
  if (maxChars === null) return { error: "max_chars must be an integer from 1000 to 12000" };
  if (args.scope !== undefined && (typeof args.scope !== "string" || !args.scope || args.scope.length > 240 || args.scope.includes("..") || args.scope.includes("\\"))) return { error: "scope must be a canonical repo-relative path" };
  return args.scope === undefined ? { query, limit, maxChars } : { query, scope: args.scope as string, limit, maxChars };
}
export function clipCodePoints(text: string, max: number): string { return Array.from(text).slice(0, max).join(""); }
function baseline(root: string, paths: string[]): number {
  let n = 0; for (const path of new Set(paths)) { try { n += Array.from(readFileSync(join(root, path), "utf8")).length; } catch {} } return n;
}
export function codexContext(root: string, args: ContextArgs, freshness: GraphFreshness) {
  const result = new Graft().ask(root, args.query, { limit: args.limit, source: true, in: args.scope });
  const text = clipCodePoints(formatAsk(result), args.maxChars);
  const returned = result.hits.length;
  const selected = returned;
  return { text, isError: false, structuredContent: buildContextReceipt({ tool: "graft_codex_context", repositoryRoot: root, freshness, evidence: { selected, returned, omitted: 0 }, truncation: { applied: false, reason: "none" }, baselineCharacters: baseline(root, result.hits.map((hit) => hit.pointer.split(":")[0])), outputCharacters: Array.from(text).length }) };
}
