import { createHash } from "node:crypto";
import { resolve } from "node:path";

export type ReceiptTool = "graft_codex_context" | "graft_codex_impact";
export type GraphFreshness = "fresh" | "refreshed" | "stale_fallback" | "disabled" | "missing";
export type TruncationReason = "none" | "budget" | "limit" | "omitted";
export interface ContextReceiptInput {
  tool: ReceiptTool; repositoryRoot: string; freshness: GraphFreshness;
  evidence: { selected: number; returned: number; omitted: number };
  truncation: { applied: boolean; reason: TruncationReason };
  baselineText?: string; outputText?: string; baselineCharacters?: number; outputCharacters?: number;
}
const DOMAIN = "graft-codex-repository-v1\0";
const TOOLS = new Set<ReceiptTool>(["graft_codex_context", "graft_codex_impact"]);
const FRESHNESS = new Set<GraphFreshness>(["fresh", "refreshed", "stale_fallback", "disabled", "missing"]);
const TRUNCATION_REASONS = new Set<TruncationReason>(["none", "budget", "limit", "omitted"]);
const codePoints = (text: string): number => Array.from(text).length;
function safeCount(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError(`${name} must be a non-negative safe integer`);
  return value;
}
function characters(text: string | undefined, count: number | undefined, name: string): number {
  if (text !== undefined) return codePoints(text);
  if (count === undefined) throw new TypeError(`${name} is required`);
  return safeCount(count, name);
}
function repositoryIdentity(root: string): string {
  const normalized = resolve(root).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return `sha256:${createHash("sha256").update(`${DOMAIN}${normalized}`, "utf8").digest("hex")}`;
}
/** Build a timestamp-free receipt; callers provide measured response text/counts. */
export function buildContextReceipt(input: ContextReceiptInput) {
  if (!TOOLS.has(input.tool) || !FRESHNESS.has(input.freshness) || !TRUNCATION_REASONS.has(input.truncation.reason) || typeof input.truncation.applied !== "boolean") {
    throw new TypeError("receipt contains an invalid enum value");
  }
  const selected = safeCount(input.evidence.selected, "evidence.selected");
  const returned = safeCount(input.evidence.returned, "evidence.returned");
  const omitted = safeCount(input.evidence.omitted, "evidence.omitted");
  if (selected !== returned + omitted) throw new TypeError("evidence.selected must equal returned plus omitted");
  if (input.truncation.applied !== (input.truncation.reason !== "none") || (input.truncation.applied && omitted === 0)) {
    throw new TypeError("truncation must describe omitted evidence truthfully");
  }
  const baseline = characters(input.baselineText, input.baselineCharacters, "baselineCharacters");
  const output = characters(input.outputText, input.outputCharacters, "outputCharacters");
  const baselineTokens = Math.ceil(baseline / 4);
  const outputTokens = Math.ceil(output / 4);
  return {
    schemaVersion: 1 as const, tool: input.tool, repository: { identity: repositoryIdentity(input.repositoryRoot) }, graph: { freshness: input.freshness },
    evidence: { selected, returned, omitted }, truncation: { applied: input.truncation.applied, reason: input.truncation.reason },
    characters: { unit: "unicode_code_points" as const, baseline, output },
    tokens: { unit: "estimated_from_characters_div_4" as const, baseline: baselineTokens, output: outputTokens, delta: Math.max(0, baselineTokens - outputTokens) },
  };
}
export function buildErrorReceipt(root: string, tool: ReceiptTool, freshness: GraphFreshness, text: string) {
  return buildContextReceipt({ tool, repositoryRoot: root, freshness, evidence: { selected: 0, returned: 0, omitted: 0 }, truncation: { applied: false, reason: "none" }, baselineCharacters: 0, outputText: text });
}

/**
 * A repository-independent receipt for the MCP configuration failure that happens
 * before a root can be selected. It deliberately has no path-derived identity.
 */
export function buildUnconfiguredReceipt(tool: ReceiptTool, text: string) {
  if (!TOOLS.has(tool)) throw new TypeError("receipt contains an invalid tool");
  const output = codePoints(text);
  return {
    schemaVersion: 1 as const, tool, repository: { identity: "unavailable" as const }, graph: { freshness: "missing" as const },
    evidence: { selected: 0, returned: 0, omitted: 0 }, truncation: { applied: false, reason: "none" as const },
    characters: { unit: "unicode_code_points" as const, baseline: 0, output },
    tokens: { unit: "estimated_from_characters_div_4" as const, baseline: 0, output: Math.ceil(output / 4), delta: 0 },
  };
}
