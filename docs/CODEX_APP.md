# Codex App operation

## Select a repository deliberately

Read the target repository's rules before using graph results or changing code. The plugin never treats its process current directory as a target repository. Its MCP server chooses a root in this order:

1. an explicit `graft mcp <absolute-repository-path>` CLI argument;
2. the first valid local `file:` workspace root supplied by a Codex host through MCP roots after initialization;
3. an explicitly forwarded, valid absolute `GRAFT_ROOT` directory.

If the host does not support MCP roots and `GRAFT_ROOT` is not provided, tools return a root-configuration error. `GRAFT_ROOT` is an environment fallback, not a request to guess from the current directory.

### Codex App fallback when MCP roots are absent

Some Codex App builds load bundled stdio MCP servers without advertising an MCP workspace root. For a trusted repository, install the stable bridge under the same MCP identifier, `codex-graft`; Codex then overrides the bundled rootless server instead of exposing a second set of tools. Run check mode first (zero writes), inspect its bounded JSON, then apply:

```powershell
.\scripts\windows\Configure-CodexGraftProject.ps1 -RepositoryRoot 'D:\path\to\repository'
.\scripts\windows\Configure-CodexGraftProject.ps1 -RepositoryRoot 'D:\path\to\repository' -Apply
```

The configurator installs `D:\CodexGraft\bridge\Start-CodexGraftMcp.ps1` with private ACLs and writes a version-independent managed `[mcp_servers.codex-graft]` block to `.codex/config.toml`. It validates and re-reads both artifacts. An exact recognized legacy block is backed up as `.codex/config.toml.codex-graft.bak`; restore that backup only with the explicit `-Apply -Rollback` operation. Foreign or ambiguous TOML fails closed.

Restart Codex App and start a new task after Apply; an already-running task keeps its original MCP process. Acceptance requires exactly one `codex-graft` server, the intended repository root, successful tool listing, and a bounded context query without a root-configuration error. The stable launcher resolves an installed compatible plugin at process start, so package upgrades do not require editing a version-pinned plugin-cache path.

Do not set a user-level `GRAFT_ROOT` when you work with multiple repositories: every rootless Graft server would inherit the same repository. Use one same-id project override per trusted repository instead. Verify the effective entry shows exactly one `codex-graft` server and that its final MCP argument is the intended repository before relying on graph output.

For a multi-repository workspace, the six compatible upstream tools can federate their existing workspace behavior. The new `graft_codex_context` and `graft_codex_impact` tools refuse an unscoped request: pass an exact child scope such as `api/src`. This keeps child repositories separate rather than creating a misleading combined graph.

## Tools and bounds

The compatible upstream tools are `graft_find_code` (default `limit: 5`), `graft_file_api`, `graft_check_freshness`, `graft_trace_calls` (default inbound direction and `depth: 1`), `graft_find_all`, and `graft_repo_map` (default `max_dirs: 16`). They remain available as `graft` engine tools.

The Codex additions are bounded:

| Tool | Default | Hard cap |
| --- | --- | --- |
| `graft_codex_context` | `limit: 6`, `max_chars: 6000` | 12 evidence blocks, 12000 Unicode code points |
| `graft_codex_impact` | inbound, `depth: 2`, `limit: 40`, `max_chars: 6000` | depth 4, 100 hits, 12000 Unicode code points |

Both additions return a versioned receipt: opaque normalized repository identity, graph freshness, selected/returned/omitted evidence counts, truncation reason, measured Unicode code points, and token values **estimated from characters divided by four**. These are not provider usage, billing, actual tokens, or guaranteed savings.

Freshness is not completeness. A fresh graph can omit dynamic dispatch, reflection, runtime-generated code, CSS or documentation relationships, and unsupported languages. Inspect source directly, use `rg` for unindexed material, confirm generators rather than generated output, and run the relevant typecheck and tests before relying on impact for a critical change.

## Build and privacy boundary

Set an absolute local cache root before launching Codex App. This installation uses:

```powershell
.\scripts\windows\Configure-CodexGraftCache.ps1 -Apply
```

The setup script defaults to `D:\CodexGraft\graphs`, disables inherited access, grants full control only to the current user and `SYSTEM`, verifies the result, and sets the user-level environment variable. Without `-Apply` it is check-only and performs no writes.

Restart Codex App after changing the user environment. The plugin forwards `CODEX_GRAFT_CACHE_ROOT`; standalone `graft build` also honors it, while an explicit CLI `--dir` takes precedence. If the variable is absent, MCP falls back to `%LOCALAPPDATA%\CodexGraft\graphs` on Windows or the XDG/home cache on Unix; standalone CLI keeps `<repo>/graft` for compatibility.

The cache root contains one opaque SHA-256 directory per normalized repository path. Graph data includes source paths, symbols, signatures, relationships, hashes, and structural fragments. It remains local: structural mode makes no network call or telemetry request. `.graft/config.json` remains ignored repository-local admission policy. Hard-secret paths are denied, but filename admission is not content DLP; never knowingly index credentials.

Run `graft build` in the selected repository to create or refresh its structural graph. MCP creates a missing external structural graph on first use. `graft build --deep` is explicit and may contact the configured provider and incur cost. No hooks are enabled by product default.

There is no automatic migration or deletion. An existing `<repo>/graft` is left untouched; after checking that the external graph works, remove an old cache only through a separate deliberate filesystem action. Never put credentials in prompts, receipts, or `.graft/config.json`.

For local retrieval measurements, follow [Benchmarking](BENCHMARKING.md). Private suites and detailed reports stay below the selected repository's ignored `.codex/graft-benchmark/` directory.
