# Reproducible local benchmark

The benchmark measures retrieval, not model intelligence or build/test speed. Use the same reviewed tasks and `topK` in three modes:

- `without-graft`: a real Codex App/manual run that did not receive Graft evidence; the collector never fabricates it.
- `current-graft`: the released/current graph and ranking.
- `candidate-graft`: the implementation being evaluated.

## Private boundary

Real project suites and records belong only in `<repository>/.codex/graft-benchmark/`. Add that exact directory to the repository's local `.git/info/exclude`, then prove it before writing data:

```powershell
git check-ignore -v --no-index -- .codex/graft-benchmark/private-suite.json
```

Do not stage suites, JSONL runs, or detailed reports. They contain prompts, task identifiers, and repository-relative expected paths. Default evaluation output is aggregate-only and omits prompts and paths. `--details` is accepted only for an untracked destination under the locally excluded directory.

## Commands

```powershell
npm.cmd run benchmark -- validate --suite scripts/benchmark/example-suite.json
npm.cmd run benchmark -- collect-graft --suite .codex/graft-benchmark/private-suite.json --repo D:\path\to\repository --mode current-graft --graft-cli D:\path\to\codex-graft\dist\cli.js --out .codex/graft-benchmark/current.jsonl
npm.cmd run benchmark -- evaluate --suite .codex/graft-benchmark/private-suite.json --runs .codex/graft-benchmark/current.jsonl
```

Collection accepts only `current-graft` and `candidate-graft`. It stores ordered unique repository-relative hit paths, wall time, one tool call, optional token counters, and a bounded error code—never source, response bodies, stderr, environment variables, or an absolute repository path. Supply `--replace` deliberately to replace an existing output. Add `--details --out .codex/graft-benchmark/report.json` only for a local private diagnostic.

## Formulas

For each task, `recall@K = relevant returned files / expected files`; `precision@K = relevant returned files / K`. Macro recall and precision are the arithmetic means across all suite tasks, with failed or missing tasks contributing zero. Mean reciprocal rank (MRR) averages `1 / rank` for the first expected file, or zero when none appears. p50 and p95 wall time use the nearest-rank rule over recorded attempts. Mean tool calls covers recorded attempts. Token totals are reported only when every included record supplies them.

## Claims gate

A synthetic example proves only the format. Do not publish a speed, token, tool-call, recall, precision, or quality claim without reviewed three-mode evidence from equivalent real tasks. For the CRM gate, use exactly 30 hand-reviewed tasks and keep the suite/results private. Report aggregate results and limitations; freshness never proves complete impact.
