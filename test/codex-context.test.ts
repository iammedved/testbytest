import { test } from "node:test";
import assert from "node:assert/strict";
import { validateContextArgs, clipCodePoints } from "../src/codex/context.js";

test("context arguments are bounded and clipping preserves Unicode code points", () => {
  assert.deepEqual(validateContextArgs({ query: "  add numbers  ", limit: 2, max_chars: 1000 }), { query: "add numbers", limit: 2, maxChars: 1000 });
  assert.match(validateContextArgs({ query: "" }).error ?? "", /query/);
  assert.match(validateContextArgs({ query: "x", limit: 13 }).error ?? "", /limit/);
  assert.equal(clipCodePoints("a😀b", 2), "a😀");
});
