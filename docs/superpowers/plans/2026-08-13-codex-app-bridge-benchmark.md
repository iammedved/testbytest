# Codex App Stable Bridge and Benchmark Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove version-pinned Codex App MCP configuration and add a privacy-preserving benchmark foundation that produces a reviewed current-Graft CRM baseline before P0 begins.

**Architecture:** A PowerShell launcher at a stable machine path resolves the highest valid installed community plugin and always starts MCP with an explicit repository root. A check-first project configurator installs that launcher and safely owns only one marked TOML block. A dependency-free Node benchmark package validates closed suite/run schemas, collects current Graft results, and calculates deterministic aggregate retrieval metrics.

**Tech Stack:** PowerShell 5.1-compatible scripts, optional PowerShell 7.x smoke verification, Node.js 20+ ESM, TypeScript node:test suite, existing compiled Graft CLI, JSON/JSONL.

## Global Constraints

- Scope is Gate 0.5 and benchmark foundation only; no P0-P3 production changes.
- The stable launcher path is `D:\CodexGraft\bridge\Start-CodexGraftMcp.ps1`; graph cache remains `D:\CodexGraft\graphs`.
- Never set or depend on a user-level `GRAFT_ROOT`; the repository root is an explicit launcher argument.
- Check mode and `-WhatIf` perform zero writes; mutation requires `-Apply` and `ShouldProcess`.
- Reject UNC, device, drive-relative, traversal, control-character, reparse-point, and containment-escape inputs.
- The bridge may execute only a validated `@iammedved/codex-graft` / `codex-graft` package below the fixed current-user community plugin cache.
- Preserve unrelated TOML byte-for-byte; replace only the marked block or the closed legacy version-pinned block.
- Benchmark defaults are aggregate-only; never commit private task suites, results, source excerpts, absolute paths, credentials, or MCP response bodies.
- Use strict RED-GREEN-REFACTOR for every behavior change and commit explicit task files only.
- P0 starts only after every acceptance gate in the design specification passes.

---

### Task 1: Stable Windows MCP launcher

**Files:**
- Create: `scripts/windows/Start-CodexGraftMcp.ps1`
- Create: `test/windows-app-bridge.test.ts`

**Interfaces:**
- Produces: `Start-CodexGraftMcp.ps1 -RepositoryRoot <absolute> -CacheRoot <absolute> [-Check] [-TestPluginCacheRoot <temp>] [-AllowTestPaths]`.
- Produces: check JSON `{ action, repositoryRoot, cacheRoot, pluginVersion, cliPath, ready }` with no environment mutation.

- [ ] **Step 1: Write launcher RED tests**

Create real temporary plugin candidates `0.1.0`, `0.2.0`, and hostile candidates. Each valid fixture contains literal matching manifests and a tiny `dist/cli.js` that writes its received arguments to an OS-temp evidence file. Assert that `-Check` selects `0.2.0`, a normal launch passes exactly `mcp` plus the repository root, and no parent environment variable changes.

- [ ] **Step 2: Run the focused test and verify RED**

Run:

```powershell
node --import tsx --test test/windows-app-bridge.test.ts
```

Expected: FAIL because `scripts/windows/Start-CodexGraftMcp.ps1` does not exist.

- [ ] **Step 3: Add hostile RED cases**

Add table-driven cases for a mismatched package name, mismatched manifest version, invalid semver directory, missing CLI, drive-relative repository, UNC cache, control character, candidate containment escape, and a reparse fixture when the current Windows test account can create one. Each case must fail before the fixture CLI executes.

- [ ] **Step 4: Implement the minimal launcher**

Implement closed path validation, fixed plugin-cache discovery, exact manifest checks, semantic version ordering via `[Version]`, final containment checks, regular-file/reparse checks, `Get-Command node.exe -CommandType Application`, process-local `CODEX_GRAFT_CACHE_ROOT`, `-Check`, and the temp-bounded test seam. Invoke Node with an argument array, never an evaluated command string.

- [ ] **Step 5: Verify GREEN under Windows PowerShell and PowerShell 7**

Run:

```powershell
node --import tsx --test test/windows-app-bridge.test.ts
powershell.exe -NoProfile -Command "[void][scriptblock]::Create((Get-Content -Raw scripts/windows/Start-CodexGraftMcp.ps1))"
pwsh.exe -NoProfile -Command "[void][scriptblock]::Create((Get-Content -Raw scripts/windows/Start-CodexGraftMcp.ps1))"
```

Expected: all launcher tests pass; both parsers exit 0.

- [ ] **Step 6: Commit Task 1**

```powershell
git add -- scripts/windows/Start-CodexGraftMcp.ps1 test/windows-app-bridge.test.ts
git diff --cached --check
git commit -m "feat(codex): add stable Windows MCP launcher" -m "Release-Note-RU: Добавлен стабильный запуск Graft в Codex App без привязки к версии плагина."
```

### Task 2: Check-first project configurator

**Recovery amendment:** Task 2 is complete only after the separately approved
[`2026-08-13-codex-app-toml-recovery.md`](2026-08-13-codex-app-toml-recovery.md)
passes its TDD, package, and independent-review gates. That recovery plan
supersedes the hand-written TOML validation detail below; the parser validates
only and never serializes the user's complete configuration.

**Files:**
- Create: `scripts/windows/CodexGraft.Project.psm1`
- Create: `scripts/windows/Configure-CodexGraftProject.ps1`
- Modify: `test/windows-app-bridge.test.ts`

**Interfaces:**
- Produces: `Configure-CodexGraftProject.ps1 -RepositoryRoot <absolute> [-CacheRoot D:\CodexGraft\graphs] [-BridgeRoot D:\CodexGraft\bridge] [-Apply]`.
- Produces: bounded JSON with `action`, normalized paths, `bridgeInstalled`, `configMatches`, `selectedPluginVersion`, and `restartRequired`.
- Consumes: Task 1 launcher source located beside the configurator.

- [ ] **Step 1: Write configurator RED tests**

Use only OS-temp repository/cache/bridge roots through a paired `-AllowTestPaths` seam. Assert check mode and `-WhatIf` leave an absent config and bridge absent; `-Apply` creates a private bridge, installs the launcher, and writes one marked `codex-graft` block while preserving literal model and unrelated MCP sections.

- [ ] **Step 2: Verify RED**

Run the focused test. Expected: FAIL because the configurator and module do not exist.

- [ ] **Step 3: Add migration and fail-closed RED cases**

Cover idempotent re-apply, exact migration of the documented `node ...\<version>\dist\cli.js mcp <root>` block, no version number in the resulting block, no `GRAFT_ROOT`, duplicate `codex-graft` sections, unknown keys, foreign commands, malformed TOML, non-empty unowned bridge roots, planted markers, permissive descendants, and reparse points.

- [ ] **Step 4: Implement bounded TOML and bridge operations**

Put pure parsing/rendering/path-validation functions in `CodexGraft.Project.psm1`. The entry script performs check-only reporting or an explicit `ShouldProcess` mutation. Use temp files plus replace/move for atomic writes. Protect the bridge root for the current user and `SYSTEM`; verify the marker, protected ACL, allow-list, and descendants before treating a repeated apply as owned.

- [ ] **Step 5: Verify GREEN and mutation safety**

Run the focused tests under the Node harness, parse both PowerShell files in 5.1 and 7.x, and run `git diff --check`. Expected: all pass and the test snapshots prove zero check-mode writes.

- [ ] **Step 6: Commit Task 2**

```powershell
git add -- scripts/windows/CodexGraft.Project.psm1 scripts/windows/Configure-CodexGraftProject.ps1 test/windows-app-bridge.test.ts
git diff --cached --check
git commit -m "feat(codex): configure project-scoped App bridge" -m "Release-Note-RU: Настройка Codex App стала проверяемой, идемпотентной и безопасной для других проектов."
```

### Task 3: Benchmark closed schemas and evaluator

**Files:**
- Create: `scripts/benchmark/schema.mjs`
- Create: `scripts/benchmark/evaluate.mjs`
- Create: `test/benchmark-schema.test.ts`
- Create: `test/benchmark-evaluate.test.ts`

**Interfaces:**
- Produces: `parseSuite(value): BenchmarkSuite` and `parseRunRecord(value): BenchmarkRunRecord`.
- Produces: `evaluateSuite(suite, records, options): BenchmarkReport`.
- `BenchmarkReport.byMode` contains deterministic counts, recallAtK, precisionAtK, mrr, wallMsP50, wallMsP95, meanToolCalls, and nullable aggregate token counters.

- [ ] **Step 1: Write schema RED tests**

Use hand-written literal fixtures for the exact schemas in the design. Assert acceptance of one valid public suite and three valid mode records. Assert rejection of unknown keys, duplicate task ids, invalid categories/modes, empty prompts, overlong values, absolute paths, backslashes, traversal, controls, secret-like paths, duplicate expected/returned files, negative/NaN/oversized numbers, mixed suite ids, and malformed JSONL.

- [ ] **Step 2: Verify schema RED**

Run:

```powershell
node --import tsx --test test/benchmark-schema.test.ts
```

Expected: module-not-found failure for `scripts/benchmark/schema.mjs`.

- [ ] **Step 3: Implement closed schema parsing**

Implement dependency-free record/key guards, exact enums, Unicode/code-point bounds, normalized relative POSIX paths, secret-segment rejection, uniqueness, and integer bounds. Errors expose only the record/task id and error code, not arbitrary input bodies.

- [ ] **Step 4: Write evaluator RED tests**

Hand-calculate a three-task fixture whose expected macro recall, precision, MRR, p50/p95, mean tool calls, failures, and missing tasks are literal assertions. Add a privacy test proving aggregate mode excludes task prompts, expected paths, returned paths, and absolute input filenames.

- [ ] **Step 5: Implement evaluator and verify GREEN**

Implement deterministic stable ordering, nearest-rank percentile selection, per-task topK slicing, aggregate-only default, and explicit local details mode. Run both benchmark test files; expected all pass.

- [ ] **Step 6: Commit Task 3**

```powershell
git add -- scripts/benchmark/schema.mjs scripts/benchmark/evaluate.mjs test/benchmark-schema.test.ts test/benchmark-evaluate.test.ts
git diff --cached --check
git commit -m "feat(benchmark): add private-safe retrieval metrics" -m "Release-Note-RU: Добавлен воспроизводимый benchmark качества поиска без публикации данных проекта."
```

### Task 4: Benchmark CLI and current-Graft collector

**Files:**
- Create: `scripts/benchmark/cli.mjs`
- Create: `scripts/benchmark/example-suite.json`
- Create: `test/benchmark-cli.test.ts`
- Modify: `package.json`

**Interfaces:**
- Produces: `npm.cmd run benchmark -- validate --suite <file>`.
- Produces: `npm.cmd run benchmark -- evaluate --suite <file> --runs <jsonl> [--out <json>] [--details]`.
- Produces: `npm.cmd run benchmark -- collect-graft --suite <file> --repo <absolute> --mode current-graft|candidate-graft --graft-cli <absolute-cli.js> --out <jsonl>`.
- Consumes: Task 3 schema and evaluator.

- [ ] **Step 1: Write CLI RED tests**

Spawn the real CLI against OS-temp files. Assert validate exit codes, aggregate JSON output, refusal to overwrite an existing output without `--replace`, and atomic output behavior. For collection, use a fake OS-temp Graft CLI that emits literal `ask --json` hits and prove ordered unique relative paths, `wallMs`, and `toolCalls: 1` are recorded without response bodies.

- [ ] **Step 2: Verify RED**

Run the CLI focused test. Expected: module-not-found failure for `scripts/benchmark/cli.mjs`.

- [ ] **Step 3: Implement CLI and collector**

Use `spawnSync(process.execPath, [graftCli, 'ask', prompt, repo, '--json', '--source', '-n', String(topK)])` with an argument array, bounded timeout, bounded stdout/stderr, and closed JSON parsing. Require explicit paths and explicit replace. Write JSON/JSONL atomically. Never implement a fake `without-graft` collector.

- [ ] **Step 4: Add package entry and public synthetic example**

Add `"benchmark": "node scripts/benchmark/cli.mjs"` to package scripts. The example suite references only public files in this fork and contains no machine-specific path.

- [ ] **Step 5: Verify GREEN**

Run all three benchmark tests and validate the example through the npm script. Expected: all pass.

- [ ] **Step 6: Commit Task 4**

```powershell
git add -- scripts/benchmark/cli.mjs scripts/benchmark/example-suite.json test/benchmark-cli.test.ts package.json
git diff --cached --check
git commit -m "feat(benchmark): add reproducible Graft collector" -m "Release-Note-RU: Benchmark теперь собирает и сравнивает результаты Graft по закрытому формату."
```

### Task 5: Product contract, docs, and package validation

**Files:**
- Modify: `README.md`
- Modify: `docs/CODEX_APP.md`
- Create: `docs/BENCHMARKING.md`
- Modify: `docs/ARCHITECTURE.md`
- Modify: `docs/THREAT_MODEL.md`
- Modify: `scripts/validate-codex-package.mjs`
- Modify: `test/codex-package-validator.test.ts`
- Modify: `test/product-docs.test.ts`
- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `.codex-plugin/plugin.json`

**Interfaces:**
- Documents the stable bridge as the supported App fallback.
- Package validator requires both Windows bridge scripts, the benchmark CLI/modules/example, and consistent `0.1.1` package/plugin versions.

- [ ] **Step 1: Write RED package and documentation contract tests**

Assert the supported App section uses the stable bridge/configurator and contains no executable version-pinned plugin-cache path. Assert benchmark docs define the three modes, aggregate-only public output, private local suites, metric formulas, and the prohibition on performance claims without three-mode evidence. Extend the real package validator fixture to fail when a required bridge or benchmark artifact is absent.

- [ ] **Step 2: Verify RED**

Run product docs, package validator, plugin, and skill-contract tests. Expected: failures name the missing stable bridge/benchmark contracts.

- [ ] **Step 3: Update product documentation and validator**

Document check, apply, restart/new-task acceptance, rollback backup, private benchmark workflow, and residual limitations. Remove the old instruction to manually edit a `0.1.0` path. Extend validator behavior rather than grepping implementation source.

- [ ] **Step 4: Bump product version only after behavior is green**

Set `package.json`, both root package records in `package-lock.json`, and `.codex-plugin/plugin.json` to `0.1.1`; update exact current-version prose and fixtures that form the public package contract.

- [ ] **Step 5: Verify GREEN and package contents**

Run focused tests, `node scripts/validate-codex-package.mjs`, build, and `npm.cmd pack --dry-run --json`. Inspect the JSON file list for bridge and benchmark artifacts.

- [ ] **Step 6: Commit Task 5**

```powershell
git add -- README.md docs/CODEX_APP.md docs/BENCHMARKING.md docs/ARCHITECTURE.md docs/THREAT_MODEL.md scripts/validate-codex-package.mjs test/codex-package-validator.test.ts test/product-docs.test.ts package.json package-lock.json .codex-plugin/plugin.json
git diff --cached --check
git commit -m "docs(product): publish stable App and benchmark contract" -m "Release-Note-RU: Версия 0.1.1 документирует устойчивый App Bridge и честный benchmark."
```

### Task 6: Private CRM suite and current baseline

**Files:**
- Local only, never stage: `<repoRoot>/.codex/graft-benchmark/<private-suite>.json`
- Local only, never stage: `<repoRoot>/.codex/graft-benchmark/<current-run>.jsonl`
- Local only, never stage: `<repoRoot>/.codex/graft-benchmark/<aggregate-report>.json`
- Local Git metadata only, never stage: selected repository `.git/info/exclude`

**Interfaces:**
- Consumes: Task 4 benchmark CLI and a fresh current graph.
- Produces: an aggregate baseline report and ignored private evidence.

- [ ] **Step 1: Add a failing privacy guard before creating private files**

Before creating the private directory, run `git check-ignore` for a probe path and verify RED when it is not protected. Add the exact line `.codex/graft-benchmark/` to the selected repository's local `.git/info/exclude`, then verify GREEN with `git check-ignore -q .codex/graft-benchmark/probe.json`. Do not change the selected repository's tracked `.gitignore`.

- [ ] **Step 2: Build the 30-task suite from source evidence**

Create exactly the category distribution defined in the design. For every task, inspect the implementation and hand-review expected files; do not derive expected files from Graft output. Validate the suite with `npm.cmd run benchmark -- validate`.

- [ ] **Step 3: Collect the current-Graft baseline**

Check graph freshness, then run `collect-graft` with the compiled current CLI and explicit repository root. Evaluate the records into aggregate-only JSON. Record exact commands, graph identity, commit SHA, task counts, and metrics in the ignored SDD report, not public docs.

- [ ] **Step 4: Confirm privacy boundary**

Run `git status --short --untracked-files=all`, a scoped secret-pattern scan over staged files, and an absolute-path scan over the public branch diff. Expected: no private suite/result file and no CRM-specific path or prompt is staged.

- [ ] **Step 5: Record local-only completion without a commit**

Record the passing `git check-ignore`, suite validation, collection, evaluation, and status evidence in the ignored SDD report. This task deliberately creates no public Git commit.

### Task 7: Real App acceptance, full verification, and review

**Files:**
- Machine-local Apply target: `D:\CodexGraft\bridge\`
- Project-local Apply target: selected trusted repository `.codex/config.toml`
- Ignored evidence: this plan's `.superpowers/sdd/` workspace

**Interfaces:**
- Consumes all previous tasks.
- Produces the Gate 0.5 acceptance report that permits or blocks P0.

- [ ] **Step 1: Re-run all focused suites before machine mutation**

Run Windows bridge/config/cache/updater/task tests, benchmark tests, plugin/skill/product tests, TypeScript no-emit, and PowerShell 5.1/7.x parsers. Stop on any failure.

- [ ] **Step 2: Run check mode against the real intended paths**

Run the project configurator without `-Apply`. Capture bounded JSON and confirm it proposes only `D:\CodexGraft\bridge` plus the selected repository's `.codex/config.toml`.

- [ ] **Step 3: Apply the reviewed local configuration**

Run with `-Apply`, preserve the reported backup, then rerun check mode. Inspect the resulting TOML: exactly one same-id server, explicit repository root, stable launcher path, cache on D, no plugin version, no `GRAFT_ROOT`.

- [ ] **Step 4: Exercise ten fresh JSON-RPC sessions**

Start the stable launcher ten times, send `initialize`, `notifications/initialized`, `tools/list`, `graft_check_freshness`, and shutdown/EOF. Assert every session returns the same explicit repository identity, expected tools, fresh graph, no root error, and no orphan process.

- [ ] **Step 5: Verify one genuinely new Codex App task**

Restart Codex App, create a new task rooted at the trusted repository, call freshness and repository map, and capture only aggregate node/file/edge counts plus the receipt. Do not treat this pre-change task as evidence.

- [ ] **Step 6: Run complete release gates**

Run:

```powershell
npm.cmd run build
npm.cmd test
node scripts/validate-codex-package.mjs
npm.cmd pack --dry-run --json
npm.cmd audit --audit-level=high
git diff --check
```

Also run the scoped secret/absolute-path scan and confirm the private benchmark directory remains untracked-and-ignored.

- [ ] **Step 7: Independent task and whole-branch review**

Create review packages from the exact task bases, obtain an independent Important/Critical review for each task, resolve findings through the bounded fix loop, then perform one whole-branch review from the branch merge-base.

- [ ] **Step 8: Publish the reviewed branch, not a release**

After fresh final verification, push `codex/codex-graft-product` and open a pull request to `main`. Do not merge, tag, create a GitHub Release, publish npm, delete plugin versions, or start P0 until the user receives and accepts the Gate 0.5 report.
