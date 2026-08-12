import { test } from "node:test";
import assert from "node:assert/strict";
import { buildContextReceipt } from "../src/codex/receipt.js";

test("receipt is deterministic, path-free, and counts Unicode code points", () => {
  const input = {
    tool: "graft_codex_context" as const,
    repositoryRoot: "C:\\Users\\alice\\private-repo",
    freshness: "fresh" as const,
    evidence: { selected: 3, returned: 2, omitted: 1 },
    truncation: { applied: true, reason: "budget" as const },
    baselineText: "abcdef😀",
    outputText: "😀",
  };
  const first = buildContextReceipt(input);
  const second = buildContextReceipt(input);
  assert.deepEqual(first, second);
  assert.match(first.repository.identity, /^sha256:[a-f0-9]{64}$/);
  assert.equal(first.characters.baseline, 7);
  assert.equal(first.characters.output, 1);
  assert.equal(first.tokens.delta, 1);
  assert.equal(JSON.stringify(first).includes("alice"), false);
  assert.equal(JSON.stringify(first).includes("private-repo"), false);
});

test("receipt rejects unsafe counts and labels omitted truncation", () => {
  assert.throws(() => buildContextReceipt({
    tool: "graft_codex_impact",
    repositoryRoot: "/repo",
    freshness: "stale_fallback",
    evidence: { selected: -1, returned: 0, omitted: 0 },
    truncation: { applied: false, reason: "none" },
    baselineCharacters: 4,
    outputCharacters: 4,
  }));
  const receipt = buildContextReceipt({
    tool: "graft_codex_impact",
    repositoryRoot: "/repo",
    freshness: "missing",
    evidence: { selected: 1, returned: 0, omitted: 1 },
    truncation: { applied: true, reason: "omitted" },
    baselineCharacters: 0,
    outputCharacters: 0,
  });
  assert.equal(receipt.truncation.reason, "omitted");
  assert.equal(receipt.tokens.unit, "estimated_from_characters_div_4");
});

test("receipt enforces evidence conservation and truncation truthfulness", () => {
  const base = {
    tool: "graft_codex_context" as const,
    repositoryRoot: "/repo",
    freshness: "fresh" as const,
    evidence: { selected: 2, returned: 1, omitted: 1 },
    truncation: { applied: true, reason: "budget" as const },
    baselineCharacters: 8,
    outputCharacters: 4,
  };
  assert.throws(() => buildContextReceipt({ ...base, evidence: { selected: 1, returned: 2, omitted: 0 } }));
  assert.throws(() => buildContextReceipt({ ...base, evidence: { selected: 2, returned: 1, omitted: 0 } }));
  assert.throws(() => buildContextReceipt({ ...base, truncation: { applied: false, reason: "budget" } }));
  assert.throws(() => buildContextReceipt({ ...base, truncation: { applied: true, reason: "none" } }));
  assert.throws(() => buildContextReceipt({ ...base, evidence: { selected: 1, returned: 1, omitted: 0 } }));
});
