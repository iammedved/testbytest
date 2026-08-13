import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { validateImpactArgs, codexImpact } from "../src/codex/impact.js";
import { writeWorkspace } from "../src/graph/workspace.js";
import { buildErrorReceipt } from "../src/codex/receipt.js";

test("impact arguments reject invalid direction, depth, and bounds", () => {
  assert.deepEqual(validateImpactArgs({ target: "add", direction: "out", depth: 2, limit: 3, max_chars: 1000 }), { target: "add", direction: "out", depth: 2, limit: 3, maxChars: 1000 });
  assert.match(validateImpactArgs({ target: "add", direction: "sideways" }).error ?? "", /direction/);
  assert.match(validateImpactArgs({ target: "add", depth: 5 }).error ?? "", /depth/);
  assert.match(validateImpactArgs({ target: "add", unknown: 1 }).error ?? "", /unknown/);
  assert.match(validateImpactArgs({ target: "add", scope: "../src" }).error ?? "", /scope/);
  for (const scope of ["/src", "src/", "src//inner", "src/./inner", "src/../inner", "C:/src", "src\\inner", "src\u0000x"]) assert.match(validateImpactArgs({ target: "add", scope }).error ?? "", /scope/);
  assert.deepEqual(validateImpactArgs({ target: "add", scope: "foo..bar/inner" }), { target: "add", direction: "in", depth: 2, limit: 40, maxChars: 6000, scope: "foo..bar/inner" });
});

test("workspace impact refuses an unscoped call and routes one explicit child", () => {
  const root = mkdtempSync(join(tmpdir(), "graft-impact-workspace-"));
  const child = join(root, "api"); mkdirSync(join(child, "src"), { recursive: true });
  writeFileSync(join(child, "src", "math.ts"), "export function add() { return 1; }\nexport function sub() { return add(); }\nexport function again() { return add(); }\n");
  execFileSync(process.execPath, ["--import", "tsx", "src/cli.ts", "build", child], { stdio: "pipe" });
  writeWorkspace(root, { version: 1, children: ["api"] });
  assert.equal(codexImpact(root, { target: "add", direction: "in", depth: 2, limit: 10, maxChars: 1000 }, "fresh").isError, true);
  const routed = codexImpact(root, { target: "add", scope: "api", direction: "in", depth: 2, limit: 10, maxChars: 1000 }, "fresh");
  assert.equal(routed.isError, false);
  assert.match(routed.text, /api\/src\/math\.ts/);
  const receipt = routed.structuredContent as any;
  assert.equal(receipt.evidence.selected, 2);
  assert.equal(receipt.evidence.returned, 2);
  assert.ok(receipt.characters.baseline > 0);
  const innerError = codexImpact(root, { target: "add", scope: "api/missing", direction: "in", depth: 2, limit: 10, maxChars: 1000 }, "fresh");
  assert.deepEqual((innerError.structuredContent as any).repository, buildErrorReceipt(child, "graft_codex_impact", "fresh", innerError.text).repository);
});
