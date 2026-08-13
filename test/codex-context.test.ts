import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { validateContextArgs, clipCodePoints, codexContext } from "../src/codex/context.js";
import { writeWorkspace } from "../src/graph/workspace.js";
import { buildErrorReceipt } from "../src/codex/receipt.js";

test("context arguments are bounded and clipping preserves Unicode code points", () => {
  assert.deepEqual(validateContextArgs({ query: "  add numbers  ", limit: 2, max_chars: 1000 }), { query: "add numbers", limit: 2, maxChars: 1000 });
  assert.match(validateContextArgs({ query: "" }).error ?? "", /query/);
  assert.match(validateContextArgs({ query: "x", limit: 13 }).error ?? "", /limit/);
  assert.match(validateContextArgs({ query: "x", unexpected: true }).error ?? "", /unknown/);
  assert.match(validateContextArgs({ query: "x", scope: "../src" }).error ?? "", /scope/);
  for (const scope of ["/src", "src/", "src//inner", "src/./inner", "src/../inner", "C:/src", "src\\inner", "src\u0000x"]) assert.match(validateContextArgs({ query: "x", scope }).error ?? "", /scope/);
  assert.deepEqual(validateContextArgs({ query: "x", scope: "foo..bar/inner" }), { query: "x", scope: "foo..bar/inner", limit: 6, maxChars: 6000 });
  assert.equal(clipCodePoints("a😀b", 2), "a😀");
});

test("workspace context requires one child scope and prefixes the selected child only", () => {
  const root = mkdtempSync(join(tmpdir(), "graft-codex-workspace-"));
  const child = join(root, "api"); mkdirSync(join(child, "src"), { recursive: true });
  writeFileSync(join(child, "src", "math.ts"), "export function add(a: number, b: number) { return a + b; }\n");
  execFileSync(process.execPath, ["--import", "tsx", "src/cli.ts", "build", child], { stdio: "pipe" });
  writeWorkspace(root, { version: 1, children: ["api"] });
  const noScope = codexContext(root, { query: "add", limit: 2, maxChars: 1000 }, "fresh");
  assert.equal(noScope.isError, true);
  const routed = codexContext(root, { query: "add", scope: "api", limit: 2, maxChars: 1000 }, "fresh");
  assert.equal(routed.isError, false);
  assert.match(routed.text, /api\/src\/math\.ts/);
  const prefixed = codexContext(root, { query: "add", scope: "api", limit: 2, maxChars: 1000 }, "refreshed", "[graft] refreshed\n");
  assert.equal((prefixed.structuredContent as any).characters.output, Array.from(prefixed.text).length);
  assert.match(prefixed.text, /^\[graft\] refreshed/);
  const innerError = codexContext(root, { query: "add", scope: "api/missing", limit: 2, maxChars: 1000 }, "fresh");
  assert.deepEqual((innerError.structuredContent as any).repository, buildErrorReceipt(child, "graft_codex_context", "fresh", innerError.text).repository);
});
