import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(resolve(root, file), "utf8");

test("product documentation states the supported Codex installation and operating boundaries", () => {
  for (const file of ["README.md", "SECURITY.md", "docs/CODEX_APP.md", "docs/WINDOWS_UPDATES.md", "docs/ARCHITECTURE.md", "docs/THREAT_MODEL.md"]) {
    assert.ok(existsSync(resolve(root, file)), `missing ${file}`);
    assert.doesNotMatch(read(file), /\b(?:TODO|TBD|<placeholder>)\b/i, `${file} contains a placeholder`);
  }
  const all = ["README.md", "SECURITY.md", "docs/CODEX_APP.md", "docs/WINDOWS_UPDATES.md", "docs/ARCHITECTURE.md", "docs/THREAT_MODEL.md"].map(read).join("\n");
  assert.match(all, /Graft Bridge for Codex — Community/);
  assert.match(all, /NanoNets\/Graft/);
  assert.match(all, /not affiliated with or endorsed by OpenAI or NanoNets/i);
  assert.match(all, /npm\.cmd ci --ignore-scripts/);
  assert.match(all, /npm\.cmd run build/);
  assert.match(all, /codex plugin marketplace add/);
  assert.match(all, /codex plugin add codex-graft@codex-graft-community/);
  assert.match(all, /GRAFT_ROOT/);
  assert.match(all, /MCP roots/i);
  assert.match(all, /graft_codex_context/);
  assert.match(all, /graft_codex_impact/);
  assert.match(all, /freshness is not completeness/i);
  assert.match(all, /source.*typecheck.*tests/i);
  assert.match(all, /no hooks/i);
  assert.match(all, /(?:explicit.*--deep|--deep.*explicit)/i);
  assert.match(all, /\.graft\/config\.json/);
  assert.match(all, /hard secret/i);
  assert.match(all, /-Apply/);
  assert.match(all, /-Rollback/);
  assert.match(all, /PT72H/);
  assert.match(all, /draft (?:pull request|PR)/i);
  assert.match(all, /never.*auto-merge|no auto-merge/i);
  assert.match(all, /GitHub private security advisory/i);
  assert.match(all, /current\s+`?0\.1\.x`?/i);
  assert.match(all, /external LocalAppData.*not enabled/i);
  assert.match(all, /target repository.*graft|graft.*target repository/i);
  assert.doesNotMatch(all, /CODEX_GRAFT_EXTERNAL_CACHE=1/);
});
