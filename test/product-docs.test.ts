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
  assert.match(all, /npx\.cmd -y @openai\/codex@latest plugin marketplace add/);
  assert.match(all, /npx\.cmd -y @openai\/codex@latest plugin add codex-graft@codex-graft-community/);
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
  assert.match(all, /CODEX_GRAFT_CACHE_ROOT/);
  assert.match(all, /D:\\CodexGraft\\graphs/);
  assert.match(all, /SHA-256/i);
  assert.match(all, /does not automatically (?:migrate|delete)|no automatic (?:migration|deletion)/i);
  assert.match(all, /restart Codex App/i);
  assert.doesNotMatch(all, /external LocalAppData.*not enabled/i);
  assert.doesNotMatch(all, /CODEX_GRAFT_EXTERNAL_CACHE=1/);
});

test("README keeps the community Codex plugin as the only executable installation path", () => {
  const readme = read("README.md");
  const supported = readme.slice(0, readme.indexOf("## Upstream historical material"));

  assert.match(supported, /npx\.cmd -y @openai\/codex@latest plugin marketplace add/);
  assert.match(supported, /npx\.cmd -y @openai\/codex@latest plugin add codex-graft@codex-graft-community/);
  assert.doesNotMatch(supported, /^codex plugin /m);
  assert.match(readme, /## Upstream historical material \(non-operational\)/);
  assert.match(readme, /not installation or operating instructions for this fork/i);
  assert.doesNotMatch(readme, /^\s*(?:npx\s+[^\n]*|npm\s+install\s+-g\s+[^\n]*)@nanonets\/graft/im);
  assert.doesNotMatch(readme, /^\s*graft init\b/im);
  assert.doesNotMatch(readme, /Where a CLI agent supports user-level `hooks\.json`/i);
});

test("Windows plugin instructions work when Codex App did not add a global CLI to PATH", () => {
  const windows = read("docs/WINDOWS_UPDATES.md");

  assert.match(windows, /npx\.cmd -y @openai\/codex@latest plugin marketplace add/);
  assert.match(windows, /npx\.cmd -y @openai\/codex@latest plugin add codex-graft@codex-graft-community/);
  assert.match(windows, /Codex App.*does not.*`codex`.*PATH/is);
  assert.doesNotMatch(windows, /^codex plugin /m);
});

test("Codex App documents a project-scoped explicit-root override without cross-repository leakage", () => {
  const codex = read("docs/CODEX_APP.md");
  const readme = read("README.md");

  assert.match(codex, /\.codex[\\/]config\.toml/);
  assert.match(codex, /\[mcp_servers\.codex-graft\]/);
  assert.match(codex, /same MCP (?:id|identifier)/i);
  assert.match(codex, /graft mcp.*absolute-repository-path/i);
  assert.match(codex, /do not set.*GRAFT_ROOT.*multiple repositories/is);
  assert.match(codex, /restart Codex App.*new task/is);
  assert.match(readme, /same-id project override/i);
  assert.match(codex, /Configure-CodexGraftProject\.ps1[^\n]*-RepositoryRoot/);
  assert.match(codex, /Start-CodexGraftMcp\.ps1/);
  assert.match(codex, /-Apply/);
  assert.match(codex, /-Rollback/);
  assert.match(codex, /config\.toml\.codex-graft\.bak/);
  assert.doesNotMatch(codex, /plugins[\\/]cache[^\n]*\b0\.1\.0\b/i);
});

test("benchmark documentation defines private-safe three-mode evidence and formulas", () => {
  const benchmark = read("docs/BENCHMARKING.md");
  for (const mode of ["without-graft", "current-graft", "candidate-graft"]) assert.match(benchmark, new RegExp(mode));
  assert.match(benchmark, /aggregate-only/i);
  assert.match(benchmark, /\.codex[\\/]graft-benchmark/);
  assert.match(benchmark, /recall@K/i);
  assert.match(benchmark, /precision@K/i);
  assert.match(benchmark, /mean reciprocal rank|MRR/i);
  assert.match(benchmark, /nearest-rank/i);
  assert.match(benchmark, /three-mode evidence/i);
  assert.match(benchmark, /do not publish|no performance claim/i);
  assert.match(benchmark, /git[ 	]+check-ignore/i);
});

test("README development setup uses the community fork and reviewable install commands", () => {
  const readme = read("README.md");
  const development = readme.slice(readme.indexOf("## Development"));

  assert.match(development, /git clone https:\/\/github\.com\/iammedved\/testbytest\.git codex-graft-community/);
  assert.match(development, /npm\.cmd ci --ignore-scripts/);
  assert.match(development, /npm\.cmd run build/);
  assert.doesNotMatch(development, /NanoNets\/context-graph-engine/);
  assert.doesNotMatch(development, /^npm install$/m);
});
