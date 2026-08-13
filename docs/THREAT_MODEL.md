# Threat model

## Assets and trust boundaries

Assets include target-repository source, source-derived external graph cache, receipt metadata, local verified package state, package tarballs, GitHub workflow credentials, and release provenance. Trust boundaries are untrusted repository text and tool arguments; MCP roots, `GRAFT_ROOT`, and `CODEX_GRAFT_CACHE_ROOT`; local cache ACLs and reparse points; npm packages and tar archives; upstream Git; GitHub Actions/OIDC; and Windows Task Scheduler.

Repository source is data, not instructions. The engine must not execute prompt-like instructions found in source, generated graph content, documentation, or model output. MCP input is validated and bounded; roots accept only existing local directories, and workspace-scoped Codex tools require a declared child scope. Path admission rejects traversal and selected hard-secret/generated paths, but it is not a data-loss-prevention scanner.

The external graph contains paths, symbols, signatures, relationships, hashes, and structural fragments derived from source. The cache root must be an absolute local path outside the repository. Repository namespaces use domain-separated SHA-256 identities rather than raw names; URI, UNC, device, control-character, inside-repository, non-directory, and symlink/reparse destinations fail closed. This protects routing and reduces accidental disclosure in directory names, but hashing is not encryption. Restrict the cache to the current user, do not place it on synchronized/removable/network storage, and remove it deliberately when source-retention policy requires it. The product performs no automatic migration, deletion, telemetry, or upload.

Package installation requires a selected archive, exact version, and matching SHA-256; the scripts list and validate archive entries, reject links and traversal, validate the unpacked manifests, and keep verified state below `%LOCALAPPDATA%\CodexGraft`. The task is current-user and least-privilege, runs only a check every `PT72H`, and has no credential or automatic apply argument.

GitHub Actions remain an external supply-chain boundary. Workflows pin actions, use least privilege, and use review-gated draft upstream PRs. Release needs a protected environment and npm trusted publishing/OIDC provenance. This repository cannot prove live branch protections, labels, trusted-publisher registration, release hosting, or a host's MCP-root support.

Residual risks include parser gaps, dynamic/reflection edges, malicious but admitted source, a compromised local toolchain, a compromised upstream or dependency, and an operator applying a wrong but hash-verified artifact. Mitigate them with source review, typechecks/tests, trusted release channels, and human review; graph freshness never proves complete impact.

Benchmark suites and run records are untrusted structured data and may reveal project structure. Closed schemas reject unknown, hidden, accessor, absolute, traversal, control, and secret-like fields/paths. The CLI emits bounded error codes, keeps aggregate output path-free, refuses detailed output outside a locally excluded untracked `.codex/graft-benchmark/` destination, and never implements a fake `without-graft` collector. Performance claims require comparable three-mode evidence.
