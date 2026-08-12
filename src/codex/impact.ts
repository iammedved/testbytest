import { loadGraphCached } from "../graph/load.js";
import { contextDirFor } from "../context/node-file.js";
import { edgeWalk, resolveSymbol, type Direction } from "../graph/traverse.js";
import { buildContextReceipt, type GraphFreshness } from "./receipt.js";
import { clipCodePoints, selectCodexRoot } from "./context.js";

export interface ImpactArgs { target: string; direction: Direction; depth: number; limit: number; maxChars: number; scope?: string; }
const integer = (v: unknown, min: number, max: number): number | null => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
export function validateImpactArgs(args: Record<string, unknown>): ImpactArgs | { error: string } {
  for (const key of Object.keys(args)) if (!["target", "direction", "depth", "limit", "max_chars", "scope"].includes(key)) return { error: `unknown argument: ${key}` };
  const target = typeof args.target === "string" ? args.target.trim() : "";
  if (!target || target.length > 512) return { error: "graft_codex_impact requires a target up to 512 characters" };
  const direction = args.direction === undefined ? "in" : args.direction;
  if (direction !== "in" && direction !== "out") return { error: "direction must be in or out" };
  const depth = args.depth === undefined ? 2 : integer(args.depth, 1, 4); const limit = args.limit === undefined ? 40 : integer(args.limit, 1, 100); const maxChars = args.max_chars === undefined ? 6000 : integer(args.max_chars, 1000, 12000);
  if (depth === null) return { error: "depth must be an integer from 1 to 4" }; if (limit === null) return { error: "limit must be an integer from 1 to 100" }; if (maxChars === null) return { error: "max_chars must be an integer from 1000 to 12000" };
  if (args.scope !== undefined && (typeof args.scope !== "string" || !args.scope || args.scope.length > 240 || args.scope.includes("..") || args.scope.includes("\\") || args.scope.startsWith("/"))) return { error: "scope must be a canonical repo-relative path" };
  return typeof args.scope === "string" ? { target, direction, depth, limit, maxChars, scope: args.scope } : { target, direction, depth, limit, maxChars };
}
export function codexImpact(root: string, args: ImpactArgs, freshness: GraphFreshness, prefix = "") {
  const selectedRoot = selectCodexRoot(root, args.scope); if ("error" in selectedRoot) return { text: selectedRoot.error, isError: true };
  const graph = loadGraphCached(contextDirFor(selectedRoot.root)); if (!graph) return { text: "no graph found — run `graft build` first", isError: true };
  const matches = resolveSymbol(graph, args.target, selectedRoot.scope ? { in: selectedRoot.scope } : {}); if (!matches.length) return { text: `no symbol "${args.target}" in the graph`, isError: true };
  const selectedHits = matches.flatMap((match) => edgeWalk(graph, match, args.direction, args.depth)).filter((hit) => hit.node !== null).sort((a, b) => a.node!.path.localeCompare(b.node!.path) || a.node!.id.localeCompare(b.node!.id)).slice(0, args.limit);
  const blocks = selectedHits.map((hit) => `${hit.relation} ${args.direction === "in" ? "←" : "→"} ${hit.node!.name} (${selectedRoot.prefix}${hit.node!.path}:${hit.node!.span})`);
  const kept: string[] = []; let used = Array.from(prefix).length;
  for (const block of blocks) { const extra = (kept.length ? 1 : 0) + Array.from(block).length; if (used + extra > args.maxChars) break; kept.push(block); used += extra; }
  const text = `${prefix}${kept.join("\n") || "no indexed dependencies"}`;
  const omitted = selectedHits.length - kept.length;
  return { text, isError: false, structuredContent: buildContextReceipt({ tool: "graft_codex_impact", repositoryRoot: selectedRoot.root, freshness, evidence: { selected: selectedHits.length, returned: kept.length, omitted }, truncation: { applied: omitted > 0, reason: omitted > 0 ? "budget" : "none" }, baselineCharacters: 0, outputCharacters: Array.from(text).length }) };
}
