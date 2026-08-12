import { loadGraphCached } from "../graph/load.js";
import { contextDirFor } from "../context/node-file.js";
import { edgeWalk, resolveSymbol, type Direction } from "../graph/traverse.js";
import { buildContextReceipt, type GraphFreshness } from "./receipt.js";
import { clipCodePoints } from "./context.js";

export interface ImpactArgs { target: string; direction: Direction; depth: number; limit: number; maxChars: number; scope?: string; }
const integer = (v: unknown, min: number, max: number): number | null => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
export function validateImpactArgs(args: Record<string, unknown>): ImpactArgs | { error: string } {
  const target = typeof args.target === "string" ? args.target.trim() : "";
  if (!target || target.length > 512) return { error: "graft_codex_impact requires a target up to 512 characters" };
  const direction = args.direction === undefined ? "in" : args.direction;
  if (direction !== "in" && direction !== "out") return { error: "direction must be in or out" };
  const depth = args.depth === undefined ? 2 : integer(args.depth, 1, 4); const limit = args.limit === undefined ? 40 : integer(args.limit, 1, 100); const maxChars = args.max_chars === undefined ? 6000 : integer(args.max_chars, 1000, 12000);
  if (depth === null) return { error: "depth must be an integer from 1 to 4" }; if (limit === null) return { error: "limit must be an integer from 1 to 100" }; if (maxChars === null) return { error: "max_chars must be an integer from 1000 to 12000" };
  return typeof args.scope === "string" ? { target, direction, depth, limit, maxChars, scope: args.scope } : { target, direction, depth, limit, maxChars };
}
export function codexImpact(root: string, args: ImpactArgs, freshness: GraphFreshness) {
  const graph = loadGraphCached(contextDirFor(root)); if (!graph) return { text: "no graph found — run `graft build` first", isError: true };
  const matches = resolveSymbol(graph, args.target, args.scope ? { in: args.scope } : {}); if (!matches.length) return { text: `no symbol "${args.target}" in the graph`, isError: true };
  const hits = matches.flatMap((match) => edgeWalk(graph, match, args.direction, args.depth)).filter((hit) => hit.node !== null).sort((a, b) => a.node!.path.localeCompare(b.node!.path) || a.node!.id.localeCompare(b.node!.id)).slice(0, args.limit);
  const text = clipCodePoints(hits.map((hit) => `${hit.relation} ${args.direction === "in" ? "←" : "→"} ${hit.node!.name} (${hit.node!.path}:${hit.node!.span})`).join("\n") || "no indexed dependencies", args.maxChars);
  return { text, isError: false, structuredContent: buildContextReceipt({ tool: "graft_codex_impact", repositoryRoot: root, freshness, evidence: { selected: hits.length, returned: hits.length, omitted: 0 }, truncation: { applied: false, reason: "none" }, baselineCharacters: 0, outputCharacters: Array.from(text).length }) };
}
