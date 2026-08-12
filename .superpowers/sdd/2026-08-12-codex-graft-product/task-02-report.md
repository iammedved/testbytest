# Task 02 - Plugin and bundled skill

## Scope

Implemented only the Task 2 plugin/skill scaffold contract and its two focused tests. No MCP roster, hooks, docs, workflows, README, or Windows tooling was changed.

## RED

Added `test/plugin.test.ts` and `test/skill-contract.test.ts` before customizing the scaffolds. The first focused run produced 8 failures: local developer identity, incorrect marketplace path, empty MCP server map, missing package assets, skill TODOs, missing graph/evidence guidance, missing safe fallbacks, and malformed UTF-8 replacement character in `agents/openai.yaml`.

## GREEN

- Added community identity, MIT, repository/homepage metadata, explicit unofficial/not-affiliated copy, and `$codex-graft` prompt.
- Added a local `node ./dist/cli.js mcp` MCP entry with a 30-second timeout; no `npx` or network URL.
- Corrected the repo-root marketplace source to `{ "source": "local", "path": "./" }` with `AVAILABLE`/`ON_INSTALL` policy.
- Added all plugin, marketplace, MCP, skill, and runtime script assets to `package.json` `files`.
- Replaced the skill TODO with graph-first navigation, freshness/completeness distinction, explicit fallbacks, bounded receipts, and secret/no-hooks/no-deep/no-network rules.
- Replaced the corrupt YAML scaffold with valid UTF-8 ASCII-hyphen metadata.

## Verification

- Focused: `node --import tsx --test test/plugin.test.ts test/skill-contract.test.ts` - 8 pass, 0 fail.
- Build: `npm.cmd run build` - pass.
- Full suite: `npm.cmd test` - 622 total, 618 pass, 0 fail, 4 skipped.
- Plugin validator: pass, using the supplied isolated PyYAML 6.0.3 `PYTHONPATH` and bundled Python runtime.
- Skill validator: pass, using the same isolated runtime.
- `npm.cmd pack --dry-run --json` - pass; 351 files, including `.codex-plugin/plugin.json`, `.mcp.json`, `.agents/plugins/marketplace.json`, `skills/codex-graft/SKILL.md`, `skills/codex-graft/agents/openai.yaml`, `dist/cli.js`, and runtime scripts.
- `git diff --check` - pass.

## Validator environment

The shell has neither `python` nor `py` on `PATH`. Validators passed with `C:\Users\Krony\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe` and `PYTHONPATH=.superpowers/sdd/2026-08-12-codex-graft-product/validator-python` (PyYAML 6.0.3). No global installation or validator modification occurred.

## Risks and boundaries

- `.mcp.json` proves only installed-package relative CLI execution. Repository-root discovery is deliberately deferred to the later Codex context task.
- The package keeps upstream runtime scripts because they are currently included by the existing package contract; the first packaging task does not alter their behavior.
- No hooks key or hooks directory was added.

## Commit

Pending final explicit staging and commit: `feat(plugin): add community Codex package`.

## PROJECT_RULES impact

Not required: the authoritative CRM rules file is outside this isolated product worktree and no repository-wide rule fact changed.
