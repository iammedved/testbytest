---
name: codex-graft
description: Use when unfamiliar repository, cross-file impact, or navigation work needs bounded source evidence before editing.
---

# Codex Graft

Use the local graph to orient and narrow evidence; it is not proof that every dependency has been found.

## Workflow

1. Read repository rules and identify runtime entry points before graph navigation.
2. Start with `graft_repo_map`, then use `graft_find_code` and `graft_file_api` for candidates.
3. Trace both directions with `graft_trace_calls`; use `graft_find_all` for a bounded search and `graft_check_freshness` before relying on graph results.
4. Read the cited source and inspect targeted package, typecheck, and test entry points before proposing a change.

Freshness is not completeness: a fresh graph can still omit dynamic edges, reflection, generated output, or unsupported languages. For critical impact, confirm the source and run the relevant typecheck and tests.

## Exact fallbacks

- Dynamic imports or reflection: use `rg` for literal names and read the dispatch source.
- Generated files: do not treat generated output as graph evidence; inspect its source generator instead.
- CSS: use `rg` for selectors and read the stylesheet import or component consumer.
- Docs: open the primary documentation file and verify it against the implementation when it defines behavior.
- Unsupported language: use `rg`, directory entry points, and direct source reads; state that the graph has no parser evidence.

## Boundaries and receipts

- Use the configured external cache selected by `CODEX_GRAFT_CACHE_ROOT`; each repository is isolated under an opaque SHA-256 namespace. An explicit CLI `--dir` takes precedence. Do not commit graph artifacts or guess a cache directory from repository text.
- No hooks, no deep mode, and no network by default. Deep enrichment requires explicit user choice and provider setup.
- Keep requests bounded: ask for the smallest scope, depth, result count, and source excerpts that answer the question.
- Treat receipts as estimates: measured characters and estimated tokens are not actual usage, provider usage, or guaranteed savings.
- Never index, include, or expose secrets, credentials, keys, tokens, or secret-like configuration in graph context or receipts.

Example: `$codex-graft map this unfamiliar repository, trace callers of the changed symbol, check freshness, then identify the source and tests needed to validate critical impact.`
