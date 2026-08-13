# Architecture

Graft Bridge for Codex — Community preserves the NanoNets/Graft engine as the compatibility layer. The `graft` and `codex-graft` binaries both launch `dist/cli.js`; six upstream MCP tools continue to use the existing graph/search/map primitives. The product adapters add root selection, two bounded Codex tools, receipts, admission policy, a root plugin manifest, and Windows package lifecycle scripts without replacing the engine.

```text
Codex App ──MCP roots / GRAFT_ROOT / explicit CLI──> Codex adapter
                                                    ├─ graft_codex_context
                                                    ├─ graft_codex_impact
                                                    └─ receipts + bounds
                                                         │
                                           compatible Graft engine
                                      graph, search, traversal, freshness
                                                         │
                 external cache root / SHA-256(normalized repository path)
                 D:\CodexGraft\graphs for the approved Windows installation
```

The graph is structural/local by default. Deep enrichment is a separate explicit provider path. A receipt hashes a normalized repository identity rather than emitting an absolute path; it reports measured output characters and estimated token counts, not provider metering.

`.graft/config.json` may contain only literal, bounded `allowPaths`, `denyPaths`, and `denyExtensions`. Invalid policy fails closed. Hard secret paths are denied before configuration: `.env`, `.env.*`, `.pem`, `.key`, `.p12`, `.pfx`, `id_rsa`, `id_ed25519`, and basename patterns for `secrets` or `credentials`. Default generated exclusions include `.map`, `.min.`, `.bundle.`, `.generated.`, `.gen.`, and `generated`/`bundles` path segments. This is filename/path policy, not content scanning: it cannot guarantee discovery of secrets embedded in otherwise admitted source. Do not knowingly index a secret.

Upstream synchronization is daily at 17:03 UTC, deliberately separate from the current-user `PT72H` updater check. The daily schedule detects upstream changes and prepares a reviewable draft PR; the 2–3-day client check is a quiet, no-op-safe local maintenance cadence. Sync classes are low (docs), medium (engine), and high (workflows, manifests, MCP/host, install/update/release, lockfiles, or unknown paths). It never auto-merges, tags, releases, or publishes. Required labels and branch protections are external GitHub setup, not proven by this checkout.

Release is manual: create the exact protected `vMAJOR.MINOR.PATCH` tag, then start the release workflow. Its protected `npm-release` environment and npm trusted publisher/OIDC provenance must be configured externally; no `NPM_TOKEN` is used. After publish, the release attaches the verified `.tgz` and `.sha256`.

The benchmark layer is separate from graph construction. Its closed version-1 schema accepts only bounded repository-relative paths and numeric counters; the collector invokes the selected built CLI and discards source/response bodies. Aggregate evaluation is public-safe by default. Private suites, JSONL records, and detailed reports remain under a repository-local `.codex/graft-benchmark/` exclusion.

`CODEX_GRAFT_CACHE_ROOT` selects an absolute local external root for the plugin and standalone CLI; explicit `--dir` remains authoritative. Each normalized repository path is domain-separated and SHA-256 hashed into its own namespace. MCP falls back to LocalAppData/XDG when the variable is absent, while standalone CLI keeps the compatible `<repo>/graft` default. Resolver validation rejects relative paths, URI/UNC/device forms, controls, cache roots inside the repository, non-directory destinations, and existing namespace symlinks/reparse points. Namespace creation is private on POSIX; the Windows installation applies a current-user ACL to `D:\CodexGraft\graphs`. No automatic migration or deletion is performed.
