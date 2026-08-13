# Codex App Stable Bridge and Benchmark Foundation Design

**Status:** approved by the user; Gate 0.5 implementation in progress

**Scope:** Gate 0.5 and the benchmark foundation only. P0 through P3 remain blocked until every acceptance gate in this document passes.

## 1. Outcome

Codex App must start one project-bound `codex-graft` MCP server for a trusted repository without embedding a plugin version such as `0.1.0` in `.codex/config.toml`. Updating or removing an old plugin-cache version must not restore `no valid MCP repository root is configured`.

The same release must provide a reusable, privacy-preserving benchmark evaluator. The evaluator is public; real repository prompts, expected paths, and run records remain local and uncommitted.

## 2. Current state and problem

The existing App fallback is functionally correct but brittle:

- `.codex/config.toml` replaces the bundled rootless server under the same id, `codex-graft`;
- the final MCP argument is the explicit repository root;
- the graph cache is `D:\CodexGraft\graphs`;
- no global `GRAFT_ROOT` is used;
- the command and `cwd` point directly into `...\codex-graft\0.1.0\...`.

An already-running Codex task keeps its original MCP process. Therefore this old task can still report the root error even after the project configuration has been corrected. A new App task is the only valid real-host acceptance environment.

## 3. Non-goals

Gate 0.5 does not:

- change CRM business code, production, Docker, databases, or deployment;
- set a user-level `GRAFT_ROOT`;
- enable hooks, deep summaries, telemetry, or network access;
- auto-install or auto-update packages;
- merge, publish, release, or delete old plugin versions without a separate authorized action;
- implement P0 Unicode/aliases, P1 ecosystem packs, P2 ranking/cache changes, or P3 language/LSP work.

## 4. Stable App bridge

### 4.1 Filesystem layout

The machine-local bridge is installed at a stable path:

```text
D:\CodexGraft\
├── bridge\
│   ├── .codex-graft-bridge-v1
│   └── Start-CodexGraftMcp.ps1
└── graphs\
    └── <opaque repository SHA-256 namespace>\
```

Executable bridge files and derived graph data stay in separate directories. `Configure-CodexGraftCache.ps1` continues to own only `graphs`. The new project configurator owns only `bridge` and the selected repository's `.codex/config.toml`.

### 4.2 Launcher resolution

`Start-CodexGraftMcp.ps1` receives explicit `-RepositoryRoot` and `-CacheRoot` arguments. It resolves the installed plugin only under the fixed current-user cache root:

```text
%USERPROFILE%\.codex\plugins\cache\codex-graft-community\codex-graft\<MAJOR.MINOR.PATCH>
```

Candidates must satisfy all of these conditions:

1. the directory name is an exact stable semantic version;
2. the directory and every candidate file are ordinary local filesystem entries, not reparse points, junctions, UNC paths, or device paths;
3. `package.json` has exactly matching `name: "@iammedved/codex-graft"` and `version`;
4. `.codex-plugin/plugin.json` has exactly matching `name: "codex-graft"` and `version`;
5. `dist/cli.js` exists as a regular file inside the candidate directory;
6. the highest valid semantic version is selected deterministically.

The launcher resolves `node.exe` as an application, sets `CODEX_GRAFT_CACHE_ROOT` only in its own process, and invokes:

```text
node <validated-cli> mcp <validated-absolute-repository-root>
```

It never falls back to the current working directory, a global `GRAFT_ROOT`, an arbitrary environment-supplied plugin directory, or an unvalidated newest directory.

`-Check` performs resolution and prints bounded JSON without starting MCP. Test-only path overrides are accepted only when both the override and all fixtures are contained by the operating-system temporary directory.

### 4.3 Project configuration

The TOML validation and lossless replacement recovery contract is specified in
[`2026-08-13-codex-app-toml-recovery-design.md`](2026-08-13-codex-app-toml-recovery-design.md).
It supersedes any Task 2 implementation detail that relies on a hand-written
TOML grammar. The external parser is validation-only; unrelated TOML is never
serialized or reformatted.

`Configure-CodexGraftProject.ps1` is check-only unless `-Apply` is present. It accepts explicit absolute local paths for the repository, cache, and bridge and rejects UNC, device, drive-relative, control-character, missing, file, and reparse-point inputs.

The managed TOML block is:

```toml
# codex-graft-project-bridge:v1
[mcp_servers.codex-graft]
command = "powershell.exe"
args = [
  "-NoProfile",
  "-ExecutionPolicy",
  "Bypass",
  "-File",
  'D:\CodexGraft\bridge\Start-CodexGraftMcp.ps1',
  "-RepositoryRoot",
  '<absolute trusted repository root>',
  "-CacheRoot",
  'D:\CodexGraft\graphs',
]
cwd = 'D:\CodexGraft\bridge'
required = true
tool_timeout_sec = 30
```

The configurator preserves unrelated TOML byte-for-byte. It may replace either its own marked block or the exact previously documented version-pinned `codex-graft` block, including that block's `mcp_servers.codex-graft.env` subsection. It fails closed on duplicate sections, unknown keys, a foreign command, or ambiguous TOML instead of overwriting it.

`-Apply` installs the launcher atomically, protects `D:\CodexGraft\bridge` for the current user and `SYSTEM`, writes the managed block atomically, re-reads both artifacts, and returns bounded JSON. Repeated application is idempotent. `-WhatIf` and check mode perform no writes.

## 5. Benchmark foundation

### 5.1 Public and private boundary

The fork contains the schema, evaluator, CLI, tests, and a synthetic public example. A real repository stores its suite and run records below its local `.codex/graft-benchmark/` directory and never stages them. Before the first file is written, that exact directory must be protected by the selected repository's local `.git/info/exclude`, and `git check-ignore` must prove the protection. The product does not create the directory automatically; the operator passes explicit input and output paths.

No benchmark run record stores source text, MCP response bodies, absolute repository paths, environment variables, or credentials. It stores only task ids, mode, ordered repository-relative returned paths, duration, tool-call count, optional token counters, and a bounded error code.

### 5.2 Suite schema

The closed version-1 suite schema is:

```json
{
  "schemaVersion": 1,
  "suiteId": "public-smoke",
  "visibility": "public",
  "tasks": [
    {
      "id": "find-mcp-entry",
      "category": "navigation",
      "prompt": "Find the MCP server entry point",
      "expectedFiles": ["src/mcp/server.ts"],
      "topK": 5
    }
  ]
}
```

`visibility` is `public` or `private`. Categories are `navigation`, `impact`, `frontend`, `ci-iac`, `desktop`, `migration`, or `other`. Task ids are unique bounded ASCII identifiers. Prompts are bounded Unicode strings. Expected files are normalized relative POSIX paths without traversal, controls, secret-like paths, or duplicates. `topK` is 1 through 20.

### 5.3 Run-record schema

Each JSONL line is a closed version-1 record:

```json
{
  "schemaVersion": 1,
  "suiteId": "public-smoke",
  "runId": "2026-08-13-current-01",
  "taskId": "find-mcp-entry",
  "mode": "current-graft",
  "returnedFiles": ["src/mcp/server.ts"],
  "wallMs": 42,
  "toolCalls": 1,
  "inputTokens": null,
  "outputTokens": null,
  "errorCode": null
}
```

Modes are `without-graft`, `current-graft`, and `candidate-graft`. Numeric values are finite non-negative integers with explicit upper bounds. Unknown keys and malformed lines fail the evaluation; a partial or mixed suite is never silently accepted.

### 5.4 Metrics

For each mode the evaluator reports:

- total, completed, failed, and missing tasks;
- macro required-file recall at each task's `topK`;
- macro precision at `topK`;
- mean reciprocal rank of the first expected file;
- p50 and p95 wall time;
- mean tool calls;
- optional aggregate input/output tokens only when every included record supplies them.

The default output is aggregate-only. `--details` may include task ids and missing expected relative paths only for a local private output destination explicitly chosen by the operator.

The collector can run the current compiled Graft CLI for `current-graft` or `candidate-graft`. It does not pretend that grep is equivalent to an agent without Graft; `without-graft` records must come from a separate App/manual runner and are only ingested by the evaluator.

### 5.5 CRM baseline

Before P0, the local private suite must contain exactly 30 reviewed tasks:

- 10 navigation;
- 8 impact;
- 5 frontend/cross-format;
- 4 CI/IaC;
- 3 desktop/migration/script tasks.

Each task has a hand-reviewed expected-file set. Gate 0.5 records the current-Graft retrieval baseline and validates the ingestion format for without-Graft App runs. Full three-mode agent benchmarking is required before publishing performance claims, not before the benchmark foundation can merge.

## 6. Security model

### Trust boundaries

- Project TOML and explicit paths are untrusted inputs to a process launcher.
- Plugin-cache directory names and manifests are untrusted until validated.
- Benchmark suite and JSONL records are untrusted structured data.
- Graphs and benchmark paths may reveal repository structure and remain local.

### Abuse cases and controls

| Abuse case | Required control |
| --- | --- |
| A planted `999.0.0` directory wins selection | exact matching manifests, regular-file checks, closed cache root, semantic sorting |
| A junction redirects execution outside the plugin cache | reject reparse points and verify final containment before execution |
| A path injects PowerShell arguments | use typed argument arrays and `-LiteralPath`; never build an evaluated command string |
| A foreign TOML section is overwritten | closed-key migration and fail-closed ambiguity handling |
| Check mode changes machine or repository state | tests snapshot bridge/config/environment state before and after |
| A benchmark path escapes the repository | normalized relative POSIX path validation |
| Public output leaks CRM structure | aggregate-only default and no committed private suite/results |

The bridge performs no network access. Package updates remain the responsibility of the separately verified updater. No secrets are indexed or written to benchmark files.

## 7. Acceptance gates

Gate 0.5 is complete only when all of the following are fresh and successful:

1. PowerShell 5.1 launcher/configurator focused tests pass.
2. Available PowerShell 7.x syntax and behavior smoke tests pass.
3. Ten independent JSON-RPC MCP startup sessions select the same valid plugin, bind the explicit root, list tools, and terminate cleanly.
4. Removing or renaming the old `0.1.0` candidate in an isolated fixture still selects the next valid version without changing project TOML.
5. Check mode, `-WhatIf`, malformed TOML, hostile paths, reparse points, fake manifests, and ambiguous versions are covered by RED-to-GREEN tests.
6. The generated project configuration contains no plugin version and no `GRAFT_ROOT`.
7. One newly created real Codex App task reports the intended repository identity, a fresh graph, and no root error. The existing pre-change task is not valid evidence.
8. Benchmark schema/evaluator/collector focused tests pass, including hostile and privacy cases.
9. A local 30-task private CRM suite validates and produces a current-Graft aggregate baseline without committing private inputs or results.
10. `npm.cmd run build`, the complete test suite, package validation, package dry-run, `npm.cmd audit --audit-level=high`, diff check, and scoped secret scan pass.
11. Independent task review and whole-branch review report no open Critical or Important findings.

P0 work may start only after all eleven gates pass and the user receives the measured Gate 0.5 report.

## 8. Git and release boundary

Implementation stays on `codex/codex-graft-product`, which is currently pushed and has no pull request. Gate 0.5 produces reviewable commits and a version bump to `0.1.1` only after behavior is green. Push and PR creation occur after independent review and fresh final verification. Merge, tag, GitHub Release, npm publication, and deletion of any old local plugin version are separate integration actions.

## 9. Rollback

The configurator writes `.codex/config.toml.codex-graft.bak` only during the first explicit migration and reports that exact path. It refuses to overwrite an existing backup with different bytes. Rollback restores that exact backup after validating it remains inside the selected repository's `.codex` directory. The bridge installer never deletes previous plugin-cache versions. If the launcher fails, restoring the backed-up project TOML returns to the prior version-pinned state.
