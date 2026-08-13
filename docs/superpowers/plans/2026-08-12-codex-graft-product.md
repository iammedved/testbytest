# Graft Bridge for Codex — Community Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Turn the NanoNets/Graft fork into a safe, separately branded Codex plugin/product with honest context receipts, Windows lifecycle tooling, and review-gated upstream automation.

**Architecture:** Preserve the upstream Graft engine and CLI as the compatibility layer. Add isolated Codex modules, an official plugin/skill package at repository root, pure/testable Windows planning helpers, and deterministic GitHub automation. All product additions are opt-in; structural graph mode is local, hooks and deep/LLM enrichment remain disabled by default.

**Tech Stack:** Node.js 20+, TypeScript 6, Node test runner, MCP JSON-RPC, PowerShell 5.1/7, Codex universal plugin manifest, GitHub Actions.

## Global Constraints

- Base branch is `main` at `fecbd71425347eee188137385b7d106e2bfd634a`; implementation branch is `codex/codex-graft-product` in `D:\CRM\.codex-worktrees\codex-graft`.
- Do not modify the selected target repository.
- Follow strict RED → GREEN → REFACTOR for behavioral changes. Configuration scaffolds may be generated first, but their contracts need tests before customization.
- Preserve the existing `graft` binary and the six upstream MCP tool names/aliases.
- No hooks, telemetry, implicit `--deep`, automatic rule-file edits, silent updates, auto-merge, or auto-publish.
- All path handling must work across Windows drives and emit normalized repository-relative POSIX paths in graph data.
- Never claim actual provider token usage. Token values are estimates derived from measured characters and labelled as estimates.
- Run dependency installation with scripts disabled first. Do not use `npm audit fix --force`.
- Pin every GitHub Action to a full commit SHA and use least permissions.

---

### Task 1: Stabilize the upstream baseline and product identity

**Files:** `src/context/savings.ts`, `src/claude/hooks.ts`, `test/savings.test.ts`, `test/claude-format.test.ts`, `test/claude-hooks.test.ts`, `package.json`, `package-lock.json`, new `src/product.ts`, new `test/product.test.ts`.

1. Add locale-independent assertions and parsing fixtures for comma, regular space, narrow no-break space, and no-break space group separators. Add product metadata tests requiring community/unofficial naming, independent repository URLs, both CLI aliases, and upstream base metadata.
2. Run `node --import tsx --test test/savings.test.ts test/claude-format.test.ts test/claude-hooks.test.ts test/product.test.ts`; confirm the current NBSP parser and upstream metadata fail for the expected reasons.
3. Use a stable ASCII numeric formatter/parser for machine-consumed savings markers. Centralize immutable product metadata in `src/product.ts`. Rename package to the community scope, expose `graft` and `codex-graft`, update links, and record upstream package/version/commit without removing compatibility exports.
4. Remove the vulnerable `gray-matter → js-yaml@3` path with a maintained compatible parser or a small internal frontmatter codec after proving graph-card behavior. Never force audit remediation.
5. Run focused tests, `npm run build`, `npm test`, and `npm audit --audit-level=high`.
6. Commit as `fix(product): stabilize metrics and establish identity`.

---

### Task 2: Scaffold and validate the Codex plugin and bundled skill

**Files:** new `.codex-plugin/plugin.json`, `.mcp.json`, `.agents/plugins/marketplace.json`, `skills/codex-graft/SKILL.md`, `skills/codex-graft/agents/openai.yaml`, `test/plugin.test.ts`, `test/skill-contract.test.ts`; modify `package.json`.

1. Use the official `plugin-creator` scaffold for `codex-graft` at repository root with skills, MCP, and repo marketplace enabled. Use the official `skill-creator` initializer for `skills/codex-graft`. Do not add hooks.
2. Add failing tests for community identity/no affiliation, semver alignment, local MCP launch with no `npx -y`, in-repository marketplace source, packaged plugin assets, and source/typecheck/test confirmation for critical impact.
3. Run `node --import tsx --test test/plugin.test.ts test/skill-contract.test.ts` and confirm scaffold placeholders fail.
4. Customize the manifest, MCP configuration, skill, and `agents/openai.yaml`. Define triggers, tool selection, fallbacks, freshness, budgets/receipts, secret policy, and prohibition on treating graph results as proof.
5. Run focused tests, plugin validator, skill validator, and `npm pack --dry-run --json`; inspect the file list.
6. Commit as `feat(plugin): add community Codex package`.

---

### Task 3: Add admission policy and versioned context receipts

**Files:** new `src/graph/admission.ts`, `src/codex/receipt.ts`, `test/graph-admission.test.ts`, `test/codex-receipt.test.ts`; modify `src/util/state.ts`, `src/graph/source-files.ts`, `src/graph/fingerprint.ts`, `src/graph/refresh.ts`, `src/mcp/tools.ts`, `src/mcp/server.ts`, `test/util-state.test.ts`, `test/graph-incremental.test.ts`, `test/graph-refresh.test.ts`, `test/mcp-tools.test.ts`, `test/mcp-server.test.ts`.

1. Add failing abuse and contract tests for tracked secret-like paths, generated paths below the size cap, normal sources, explicit deny extensions, traversal attempts, deterministic receipts, no source text/username, freshness states, truncation, and honest estimated units.
2. Run the focused tests and confirm missing modules/tools fail.
3. Implement a pure `AdmissionDecision` API and apply it during source selection so build and fingerprint use the identical set. Extend the existing local `.graft/config.json` only with bounded literal `allowPaths`, `denyPaths`, and `denyExtensions`; do not allow regex, globs, code evaluation, traversal, or overriding hard secret denies. Invalid admission configuration fails closed without replacing the file.
4. Add a deterministic versioned receipt builder with no timestamp or absolute path. Measure receipt character counts as Unicode code points supplied by the later Codex tools, keep graph `NodeV1.chars` out of the receipt contract, and label token values explicitly as estimates. Add a typed refresh status and dormant optional `structuredContent` plumbing; the six upstream tools and their response bytes remain unchanged, and only Task 4's new tools will attach receipts.
5. Run focused tests, graph/fingerprint/refresh tests, build, and full suite.
6. Commit as `feat(safety): add admission policy and context receipts`.

---

### Task 4: Add bounded Codex context and impact tools

**Files:** new `src/codex/context.ts`, `src/codex/impact.ts`, `src/mcp/root.ts`, `test/codex-context.test.ts`, `test/codex-impact.test.ts`; modify `.mcp.json`, `src/mcp/tools.ts`, `src/mcp/server.ts`, `src/mcp/instructions.ts`, `src/cli.ts`, `src/index.ts`, `test/plugin.test.ts`, `test/mcp-tools.test.ts`, `test/mcp-server.test.ts`.

1. Specify failing tests for `graft_codex_context` and `graft_codex_impact`: schemas, bounds, deterministic ordering, workspace behavior, invalid scope/depth, clipping/truncation, receipts, and preservation of upstream tools/aliases.
2. Run the focused tests and confirm the new tools are absent.
3. Compose existing repo map, ask, symbol resolution, and edge traversal. Enforce conservative defaults and hard caps. Measure receipt baselines and visible output directly as Unicode code points; do not reuse the legacy graph `chars` field, whose units differ by parser. Add no new index, vector database, LLM call, or network dependency.
4. Make the installed plugin select the user's repository safely: an explicit `graft mcp <dir>` wins; otherwise, after MCP initialization, request negotiated local `file:` roots and adopt the first valid existing directory. Support only an explicitly forwarded and equally validated `GRAFT_ROOT` fallback. Never treat the plugin process `cwd` as the user's project, never request roots before `notifications/initialized`, and keep the last valid root across malformed `roots/list_changed` responses.
5. Run focused MCP/context tests, build, and full suite.
6. Commit as `feat(codex): add bounded context and impact tools`.

---

### Task 5: Implement safe Windows lifecycle tooling

**Files:** new `scripts/windows/CodexGraft.Updater.psm1`, `Install-CodexGraft.ps1`, `Update-CodexGraft.ps1`, `Register-CodexGraftUpdater.ps1`, `Unregister-CodexGraftUpdater.ps1`, `test/windows-updater.test.ts`, `test/windows-task.test.ts`, and fixtures under `test/fixtures/windows-updater/`.

1. Add tests that spawn PowerShell in isolated temporary directories and prove: default is non-mutating; `-Apply` gates writes; exact semver validation; malformed state fails closed; atomic state; rollback uses recorded verified version/digest; foreign config survives; task XML is current-user, least-privilege, 72-hour, check-only, and credential-free.
2. Run focused tests and confirm the missing scripts fail.
3. Keep decision logic pure in the module. Scripts render a plan by default and call mutations only behind `-Apply`. Store and verify releases only under `%LOCALAPPDATA%\\CodexGraft`; never edit Codex configuration or its internal plugin cache directly. The supported activation boundary is the fixed-argument Codex CLI flow (`plugin marketplace add` followed by `plugin add codex-graft@codex-graft-community`) against the verified local marketplace, with an explicit executable and no shell evaluation. Allow test dependency injection only through explicit data parameters, never environment command strings or script blocks.
4. Run focused tests in Windows PowerShell 5.1 and PowerShell 7 when present. Use ScriptAnalyzer only if already installed.
5. Commit as `feat(windows): add check-first lifecycle tooling`.

---

### Task 6: Add fail-closed upstream sync and release gates

**Files:** new `scripts/classify-upstream-sync.mjs`, `test/upstream-sync-classifier.test.ts`, `.github/workflows/upstream-sync.yml`, `.github/workflows/release.yml`, `docs/UPSTREAM_SYNC.md`, `docs/RELEASING.md`; modify `.github/workflows/ci.yml`.

1. Add failing tests for docs-only low risk, engine source medium risk, workflow/manifest/lock/MCP/host/install/update/release high risk, unknown path high risk, empty diff, path injection, and workflow invariants: full-SHA Actions, least permissions, no force push, no auto-merge, no tag/release/publish in sync, manual release boundary.
2. Run focused tests and confirm missing artifacts fail.
3. Implement a deterministic classifier. The daily/manual workflow fetches only hard-coded upstream, creates/updates `automation/upstream-sync`, merges without force, tests, classifies, and opens/updates a draft PR. The release workflow is manual/tag-gated, uses a clean frozen install, verifies package contents, and uses trusted publishing/provenance without npm tokens.
4. Run focused tests, parse workflow YAML, build, full suite, and audit; manually inspect permissions and shell interpolation.
5. Commit as `ci: add reviewed upstream and release gates`.

---

### Task 7: Documentation, end-to-end verification, and independent review

**Files:** modify `README.md`, `SECURITY.md`; new `docs/CODEX_APP.md`, `docs/WINDOWS_UPDATES.md`, `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `test/product-docs.test.ts`.

1. Add failing documentation tests for unofficial disclosure, GitHub/plugin install, structural-local versus explicit deep mode, no-hook default, external cache, Windows check/apply/rollback/task lifecycle, upstream review, limitations, and source/typecheck/test verification.
2. Implement documentation with PowerShell 5.1-copyable commands and no placeholder repository/package names.
3. From a clean install with scripts initially disabled, run focused tests, `npm test`, `npm run build`, `npm audit --audit-level=high`, plugin/skill validators, `npm pack --dry-run --json`, local MCP smoke, updater check-only smoke, task XML smoke, `git diff --check`, and a secret-pattern scan of the diff.
4. Review plan coverage line by line; dispatch an independent whole-branch reviewer; fix every critical/important finding and rerun affected verification plus the full gate.
5. Commit as `docs: publish Codex product operations guide`.

---

### Task 8: Move Codex graph artifacts to an external per-repository cache

**Files:** new `src/context/external-cache.ts`, `test/external-cache.test.ts`; modify `src/context/node-file.ts`, `src/mcp/server.ts`, `.mcp.json`, `scripts/validate-codex-package.mjs`, `test/plugin.test.ts`, `test/codex-package-validator.test.ts`, `test/mcp-server.test.ts`, `skills/codex-graft/SKILL.md`, `README.md`, `docs/CODEX_APP.md`, `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `docs/WINDOWS_UPDATES.md`, and `test/product-docs.test.ts`.

**Interfaces:**

- `resolveExternalCacheRoot(options?: ExternalCacheOptions): string` consumes `CODEX_GRAFT_CACHE_ROOT`, platform cache variables, and a home directory; it returns one validated absolute local cache root or throws a bounded configuration error.
- `externalContextDirFor(repositoryRoot: string, options?: ExternalCacheOptions): string` returns `<cache-root>/<64-lowercase-hex>` using a domain-separated SHA-256 over the normalized absolute repository path.
- `contextDirFor(root, override)` preserves explicit `override`; when `CODEX_GRAFT_CACHE_ROOT` is present it uses `externalContextDirFor`; otherwise standalone CLI compatibility remains `<repo>/graft`.
- `startMcpServer` supplies `externalContextDirFor(root)` whenever no explicit graph-directory override exists, so negotiated roots, `GRAFT_ROOT`, and explicit MCP repository roots use the same external policy.

1. Add RED tests with literal expected properties: deterministic 64-hex namespaces, Windows path case normalization, repository isolation, explicit `--dir` precedence, D-drive cache selection, LocalAppData/XDG fallbacks, and rejection of relative, URI, UNC/device, control-character, in-repository, and symlink namespace inputs.
2. Add a real stdio RED test that calls an MCP tool for a temporary repository with an isolated external root, then proves a graph exists only under the computed namespace and `<repo>/graft` was not created. Confirm `node --import tsx --test test/external-cache.test.ts test/mcp-server.test.ts test/plugin.test.ts test/codex-package-validator.test.ts` fails because the resolver and forwarded variable are absent.
3. Implement `src/context/external-cache.ts` with no new dependency. Validate environment input at the boundary, use platform-specific path semantics, use `sha256("codex-graft-cache-v1\\0" + normalizedRoot)`, and create no files during resolution. Update `contextDirFor` and the MCP dispatch so explicit overrides win and invalid cache configuration becomes the existing receipt-bearing soft error for Codex tools.
4. Update `.mcp.json` to forward exactly `GRAFT_ROOT` and `CODEX_GRAFT_CACHE_ROOT`; update the dependency-free release validator and package/plugin tests. Do not add hooks, network calls, telemetry, automatic cache migration, or deletion.
5. Replace the documented in-repository limitation with the external-cache contract, the approved Windows command `[Environment]::SetEnvironmentVariable('CODEX_GRAFT_CACHE_ROOT', 'D:\CodexGraft\graphs', 'User')`, restart requirement, privacy warning, and explicit cleanup/migration boundaries.
6. Run focused tests, TypeScript no-emit, build, full suite, audit, plugin/skill/package validators, package dry run, and a clean `npm ci --ignore-scripts` Windows checkout. Configure `D:\CodexGraft\graphs` only after code verification, apply a current-user Windows ACL, and smoke-test a temporary repository without copying real project secrets into the cache.
7. Dispatch an independent security/API review; fix every Critical/Important finding and repeat affected gates. Commit as `feat(cache): isolate Codex graphs on external storage`.

## Plan self-review

- Every approved surface is mapped to a task: identity, plugin, skill, safety policy, receipts, context/impact, Windows lifecycle, upstream sync, release, documentation, and review.
- Product code and test type names are consistent across tasks.
- All steps name exact files, commands, and acceptance behavior; no placeholder remains.
- External mutations (repository rename, branch protection, npm trusted publisher, scheduled task creation, release, merge) remain outside implementation and require their own execution/approval boundary. The user explicitly authorized the current-user cache root `D:\CodexGraft\graphs` on 2026-08-13; this does not authorize any other persistent source-derived-data destination.
