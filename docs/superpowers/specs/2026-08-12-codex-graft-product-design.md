# Graft Bridge for Codex — Community: Product Design

## Status

Approved in conversation on 2026-08-12. This document turns the approved direction into a durable repository contract.

## Product boundary

This repository remains a real fork of `NanoNets/Graft` and becomes a separately branded, unofficial community product for Codex. It preserves the upstream Graft engine and compatible `graft` CLI while adding a Codex-first plugin, safer local setup, observable context receipts, Windows lifecycle tooling, and guarded upstream synchronization.

The product is not affiliated with or endorsed by OpenAI or NanoNets. Public copy must use the display name **Graft Bridge for Codex — Community**. Repository and executable identifiers may use `codex-graft` where a short machine name is required.

## Goals

- Install as a valid Codex plugin from a GitHub repository or marketplace entry.
- Run Graft locally over an explicitly selected repository with no network use in structural mode.
- Keep graph caches outside tracked source by default and never modify repository rule files implicitly.
- Give agents one context-oriented response and one impact-oriented response with machine-readable receipts.
- Make estimates honest: report measured characters and clearly labelled estimated tokens, never provider usage or guaranteed savings.
- Exclude secret-like and generated source paths by default through one deterministic admission policy shared by build, refresh, and fingerprinting.
- Provide Windows check/install/update/rollback/task tooling that is check-only by default and current-user/least-privilege.
- Pull upstream changes into reviewable merge PRs, never directly into `main`, never automatically publish, tag, or merge.

## Non-goals for the first product release

- No Codex hooks. The upstream hook implementation assumes Claude payloads and edit-tool names and is not a verified Codex runtime contract.
- No implicit `--deep`; LLM enrichment always requires an explicit user choice and provider configuration.
- No telemetry.
- No silent background installation or update.
- No automatic edits to `AGENTS.md`, `CLAUDE.md`, `PROJECT_RULES.md`, `.gitignore`, or `.ignore` through the Codex plugin path.
- No claim that graph impact analysis is complete. Type checking, tests, and source confirmation remain required for critical changes.

## Architecture

### 1. Upstream-compatible engine

Existing `graft` CLI and six upstream MCP tools stay compatible. Product additions use additive modules and tools. Upstream merges are ordinary merge commits on automation branches so fork history remains auditable.

### 2. Codex plugin

The repository root is a universal Codex plugin:

- `.codex-plugin/plugin.json` contains product identity and version.
- `.mcp.json` launches the built local CLI in MCP mode without `npx -y` or an unpinned network fetch.
- `skills/codex-graft/SKILL.md` teaches Codex when to use the graph, when to fall back to `rg`, and how to validate impact.
- `.agents/plugins/marketplace.json` exposes a repo-local marketplace entry.

The plugin does not enable hooks. The MCP server is the only runtime integration in the first release.

#### External graph cache

The Codex MCP path stores source-derived graph artifacts outside the target repository. An explicit standalone `--dir` remains authoritative. Otherwise `CODEX_GRAFT_CACHE_ROOT` selects an absolute local cache root; for this installation the approved value is `D:\CodexGraft\graphs`. When the variable is absent, the MCP adapter falls back to `%LOCALAPPDATA%\CodexGraft\graphs` on Windows or `$XDG_CACHE_HOME/codex-graft/graphs` (then `$HOME/.cache/codex-graft/graphs`) on Unix. The compatible standalone CLI keeps its historical `<repo>/graft` default unless the environment variable is explicitly set.

Each repository receives a directory named by a domain-separated SHA-256 of its normalized absolute repository path. Directory names never contain the repository name or raw path. Relative paths, URI forms, UNC/device paths, control characters, a cache root inside the repository, and a reparse/symlink repository namespace fail closed. External namespace directories are private to the current user where the platform exposes POSIX modes. Existing `<repo>/graft` caches are neither migrated nor deleted automatically; the first external use rebuilds from the admission-filtered source set.

### 3. Codex-native context and impact API

Two additive MCP tools compose existing primitives:

- `graft_codex_context`: repository orientation plus ranked implementation evidence within a configurable output budget.
- `graft_codex_impact`: inbound/outbound dependency evidence for a symbol or file, with explicit depth and truncation.

Every response carries a versioned receipt with tool name, normalized repository identity, graph freshness, evidence/truncation counts, baseline characters, output characters, and an explicitly estimated token delta. Receipts contain no source text, secrets, machine username, or API key.

### 4. Admission policy

One pure admission module decides whether a candidate source path enters the graph. Default denies cover secret-like configuration/key paths and conventional generated/bundled artifacts. A repository-local config may narrow or extend policy only when explicitly present. The same admitted file set must feed graph build, fingerprinting, refresh, and retrieval.

### 5. Windows lifecycle

PowerShell scripts share a module that separates planning from mutation:

- `Install-CodexGraft.ps1` is check-only unless `-Apply` is present; exact version pins are supported.
- `Update-CodexGraft.ps1` checks by default and applies only with `-Apply`; it records the last verified version for rollback.
- `Register-CodexGraftUpdater.ps1` creates a visible current-user task that runs a check every 72 hours with least privilege and never passes `-Apply`.
- Unregister removes only the named task owned by this product.

State is atomic, contains no credentials, and lives below the current user's local application data. Malformed state or foreign configuration fails closed.

### 6. Upstream and release automation

A scheduled workflow checks upstream daily at an off-peak minute. When upstream moved, it creates or updates an `automation/upstream-sync` branch, merges upstream, runs Linux and Windows verification, generates a deterministic risk report, and opens a draft PR. Unknown paths and changes to workflows, manifests, install/update code, MCP/host code, or release code are high risk.

Release publishing is a separate manually approved workflow. It uses least permissions and npm trusted publishing/provenance when configured. Synchronization never triggers a release by design.

## Threat model

Trust boundaries are upstream Git, npm packages, GitHub Actions, local repository contents, Codex tool arguments, user configuration, and Windows Task Scheduler.

Controls:

- Pin Actions to full commit SHAs and keep workflow permissions minimal.
- Never evaluate repository text or model output as shell code.
- Validate MCP arguments and bound depth, limits, path scope, and output sizes.
- Treat source and generated graph content as untrusted; do not follow instructions embedded in code.
- Install dependencies initially with scripts disabled; approve only required native build scripts.
- Refuse malformed configuration/state instead of replacing it.
- Never store tokens in updater state or receipts.
- Treat the external graph cache as source-derived sensitive data: validate its root, isolate repositories by SHA-256 namespace, and never store admitted hard-secret paths.
- Never auto-merge, auto-tag, or auto-publish upstream sync results.

## Compatibility and versioning

The fork version is independent from upstream but records the upstream base version/commit. Existing six MCP tool names and `graft` CLI remain available. Product-only changes are additive until a separately documented breaking release.

## Acceptance

The first release is acceptable only when:

- plugin and skill validators pass;
- clean install/build and the full test suite pass on Windows and Linux CI;
- baseline Windows locale failures are fixed without locale-dependent parsing;
- no-argument Windows updater invocations are demonstrably non-mutating;
- risk classification fails closed and the sync workflow cannot merge or publish;
- `npm audit` has no unmitigated reachable high/critical finding;
- generated package contents include every file required by the plugin/MCP path;
- an MCP call with `CODEX_GRAFT_CACHE_ROOT=D:\CodexGraft\graphs` writes only below the expected SHA-256 namespace and leaves `<repo>/graft` untouched;
- an independent final review finds no open critical or important issue.
