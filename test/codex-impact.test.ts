import { test } from "node:test";
import assert from "node:assert/strict";
import { validateImpactArgs } from "../src/codex/impact.js";

test("impact arguments reject invalid direction, depth, and bounds", () => {
  assert.deepEqual(validateImpactArgs({ target: "add", direction: "out", depth: 2, limit: 3, max_chars: 1000 }), { target: "add", direction: "out", depth: 2, limit: 3, maxChars: 1000 });
  assert.match(validateImpactArgs({ target: "add", direction: "sideways" }).error ?? "", /direction/);
  assert.match(validateImpactArgs({ target: "add", depth: 5 }).error ?? "", /depth/);
});
