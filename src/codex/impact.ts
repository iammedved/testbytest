import { loadGraphCached } from "../graph/load.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contextDirFor } from "../context/node-file.js";
import { edgeWalk, resolveSymbol, type Direction } from "../graph/traverse.js";
import { buildContextReceipt, buildErrorReceipt, type GraphFreshness } from "./receipt.js";
import { clipCodePoints, isCanonicalScope, selectCodexRoot } from "./context.js";

export interface ImpactArgs { target: string; direction: Direction; depth: number; limit: number; maxChars: number; scope?: string; }
const integer = (v: unknown, min: number, max: number): number | null => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
function sourceCharacters(root: string, paths: string[]): number {
  let count = 0;
  for (const path of new Set(paths)) try { count += Array.from(readFileSync(join(root, path), "utf8")).length; } catch {}
  return count;
}
export function validateImpactArgs(args: Record<string, unknown>): ImpactArgs | { error: string } {
  for (const key of Object.keys(args)) if (!["target", "direction", "depth", "limit", "max_chars", "scope"].includes(key)) return { error: `unknown argument: ${key}` };
  const target = typeof args.target === "string" ? args.target.trim() : "";
  if (!target || target.length > 512) return { error: "graft_codex_impact requires a target up to 512 characters" };
  const direction = args.direction === undefined ? "in" : args.direction;
  if (direction !== "in" && direction !== "out") return { error: "direction must be in or out" };
  const depth = args.depth === undefined ? 2 : integer(args.depth, 1, 4); const limit = args.limit === undefined ? 40 : integer(args.limit, 1, 100); const maxChars = args.max_chars === undefined ? 6000 : integer(args.max_chars, 1000, 12000);
  if (depth === null) return { error: "depth must be an integer from 1 to 4" }; if (limit === null) return { error: "limit must be an integer from 1 to 100" }; if (maxChars === null) return { error: "max_chars must be an integer from 1000 to 12000" };
  if (args.scope !== undefined && !isCanonicalScope(args.scope)) return { error: "scope must be a canonical repo-relative path" };
  return typeof args.scope === "string" ? { target, direction, depth, limit, maxChars, scope: args.scope } : { target, direction, depth, limit, maxChars };
}
export function codexImpact(root: string, args: ImpactArgs, freshness: GraphFreshness, prefix = "", dirOverride?: string) {
  let receiptRoot = root;
  try {
  const selectedRoot = selectCodexRoot(root, args.scope, dirOverride); if ("error" in selectedRoot) { const text = `${prefix}${selectedRoot.error}`; return { text, isError: true, structuredContent: buildErrorReceipt(root, "graft_codex_impact", freshness, text) }; }
  receiptRoot = selectedRoot.root;
  const graph = loadGraphCached(contextDirFor(selectedRoot.root, selectedRoot.dirOverride)); if (!graph) { const text = `${prefix}no graph found — run \`graft build\` first`; return { text, isError: true, structuredContent: buildErrorReceipt(selectedRoot.root, "graft_codex_impact", freshness, text) }; }
  const matches = resolveSymbol(graph, args.target, selectedRoot.scope ? { in: selectedRoot.scope } : {}); if (!matches.length) { const text = `${prefix}no symbol "${args.target}" in the graph`; return { text, isError: true, structuredContent: buildErrorReceipt(selectedRoot.root, "graft_codex_impact", freshness, text) }; }
  const unique = new Map<string, ReturnType<typeof edgeWalk>[number]>();
  for (const hit of matches.flatMap((match) => edgeWalk(graph, match, args.direction, args.depth))) if (hit.node && !unique.has(hit.node.id)) unique.set(hit.node.id, hit);
  const selectedHits = [...unique.values()].sort((a, b) =>
    a.node!.path.localeCompare(b.node!.path) || a.node!.id.localeCompare(b.node!.id) || ((a.depth ?? 0) - (b.depth ?? 0)) || a.relation.localeCompare(b.relation),
  );
  const limitedHits = selectedHits.slice(0, args.limit);
  const limitOmitted = selectedHits.length - limitedHits.length;
  const blocks = limitedHits.map((hit) => `${hit.relation} ${args.direction === "in" ? "←" : "→"} ${hit.node!.name} (${selectedRoot.prefix}${hit.node!.path}:${hit.node!.span})`);
  const kept: string[] = []; let used = Array.from(prefix).length;
  for (const block of blocks) { const extra = (kept.length ? 1 : 0) + Array.from(block).length; if (used + extra > args.maxChars) break; kept.push(block); used += extra; }
  const text = `${prefix}${kept.join("\n") || "no indexed dependencies"}`;
  const omitted = selectedHits.length - kept.length;
  const reason = limitOmitted > 0 ? "limit" : omitted > 0 ? "budget" : "none";
  return { text, isError: false, structuredContent: buildContextReceipt({ tool: "graft_codex_impact", repositoryRoot: selectedRoot.root, freshness, evidence: { selected: selectedHits.length, returned: kept.length, omitted }, truncation: { applied: omitted > 0, reason }, baselineCharacters: sourceCharacters(selectedRoot.root, selectedHits.map((hit) => hit.node!.path)), outputCharacters: Array.from(text).length }) };
  } catch (error) {
    const text = `${prefix}${error instanceof Error ? error.message : String(error)}`;
    return { text, isError: true, structuredContent: buildErrorReceipt(receiptRoot, "graft_codex_impact", freshness, text) };
  }
}
