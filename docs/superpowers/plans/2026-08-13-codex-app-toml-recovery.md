# Codex App TOML Recovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete Gate 0.5 Task 2 by replacing the handwritten TOML scanner with bounded full-document validation and preserving every byte outside the Graft-owned block.

**Architecture:** A bundled ESM helper validates TOML from standard input with the exact `smol-toml@1.7.1` parser and returns only a fixed success token. PowerShell invokes that helper through a bounded child process, keeps ownership recognition closed, and splices a half-open owned span without serializing or normalizing the rest of the document. Package validation proves the helper and exact runtime dependency ship together.

**Tech Stack:** Windows PowerShell 5.1, PowerShell 7.x, Node.js 20+ ESM, `smol-toml@1.7.1`, npm lockfile v3, TypeScript `node:test`.

## Global Constraints

- Scope is the approved recovery contour for Gate 0.5 Task 2 only; benchmark Tasks 3-7 and P0-P3 remain blocked.
- Use the exact runtime dependency `smol-toml@1.7.1`; no range, alternate parser, serializer, or vendored parser is allowed.
- The parser validates the complete document only; product code must never call `smol-toml.stringify` or rewrite the whole TOML file.
- Preserve every byte outside the half-open Graft-owned span, including LF/CRLF style, blank lines, comments, and end-of-file newline state.
- The validator reads at most 1 MiB from standard input, has no filesystem/network behavior, emits no input/parsed values/stack trace, and returns exactly `OK` on success.
- The PowerShell process wrapper resolves an application, uses no evaluated command string, enforces a 5-second timeout, and maps every failure to `Invalid TOML configuration`.
- Check mode and `-WhatIf` remain zero-write; mutation still requires `-Apply` and `ShouldProcess` and uses the existing atomic/ACL/reparse/rollback controls.
- New or behaviorally changed source/test files stay below 500 physical lines; use a new recovery test file instead of growing `test/windows-app-bridge.test.ts` beyond its current 456 lines.
- Install the dependency with lifecycle scripts disabled, inspect the lockfile diff, and retain the existing npm-only package boundary.
- Use strict RED-GREEN-REFACTOR, explicit file staging, a Russian release-note trailer, independent task review, and no push/PR/merge/tag/publish/live App mutation in this task.

---

### Task 1: Recover complete TOML validation and lossless replacement

**Files:**
- Create: `scripts/windows/validate-codex-toml.mjs`
- Create: `test/windows-app-toml-recovery.test.ts`
- Modify: `scripts/windows/CodexGraft.Project.psm1`
- Modify: `scripts/windows/Configure-CodexGraftProject.ps1`
- Modify: `scripts/validate-codex-package.mjs`
- Modify: `test/codex-package-validator.test.ts`
- Modify: `package.json`
- Modify: `package-lock.json`

**Interfaces:**
- Produces CLI helper: `node scripts/windows/validate-codex-toml.mjs`, consuming UTF-8 TOML on stdin, writing exactly `OK\n` and exit `0` for valid input, otherwise a bounded generic diagnostic and non-zero exit.
- Produces PowerShell function: `Invoke-CodexGraftTomlValidation -Text <string> [-ValidatorPath <absolute-file>] [-TimeoutMilliseconds 5000]`, returning no parsed data and throwing exactly `Invalid TOML configuration` on any failure.
- Changes `Get-CodexGraftConfigState` to call full-document validation before classifying the owned block and to return a half-open `[Start, End)` range that excludes following line-ending bytes.
- Changes configurator composition to validate the complete candidate `$new` once more before `ShouldProcess` and before any bridge, backup, or config mutation.
- Extends `validateCodexPackage(root)` to require `package.json.dependencies['smol-toml'] === '1.7.1'` and a regular packaged `scripts/windows/validate-codex-toml.mjs` file.

- [ ] **Step 1: Add dependency and helper RED tests**

Create `test/windows-app-toml-recovery.test.ts` with a direct helper runner:

```ts
function runValidator(input: string) {
  return spawnSync(process.execPath, ['scripts/windows/validate-codex-toml.mjs'], {
    cwd: resolve('.'),
    input,
    encoding: 'utf8',
    maxBuffer: 64 * 1024,
  });
}
```

Assert that the helper accepts `title = "[literal]"`, single-quoted literal strings, multiline strings, quoted keys, inline tables, and arrays of tables. Assert it rejects `value = 'unterminated`, `value = nope`, duplicate keys/tables, unterminated arrays, and more than `1_048_576` UTF-8 bytes. For every rejection, assert stdout/stderr do not include a unique sentinel from the input and do not include `stack`.

- [ ] **Step 2: Run the helper test and record RED**

Run:

```powershell
node --import tsx --test test/windows-app-toml-recovery.test.ts
```

Expected: FAIL because `scripts/windows/validate-codex-toml.mjs` does not exist.

- [ ] **Step 3: Install the exact parser without lifecycle scripts**

Run:

```powershell
npm.cmd install --save-exact --ignore-scripts smol-toml@1.7.1
```

Inspect `package.json` and `package-lock.json`. The root dependency value must be exactly `1.7.1`; the lockfile entry must contain registry integrity `sha512-PPlsspAZ4jbMBu5DMFhfUGDQLu/vrL4SyBROVS37x8ynnVmFIs1VPBz1Co8Xks3TvpIaZXmU85y4DrQ+UyVFoQ==`, Node `>= 18`, and no dependency subtree or install lifecycle script.

- [ ] **Step 4: Implement the minimal stdin validator and reach helper GREEN**

Implement the helper with this bounded structure:

```js
import { parse } from 'smol-toml';

const MAX_BYTES = 1024 * 1024;
let text = '';
let bytes = 0;
process.stdin.setEncoding('utf8');

try {
  for await (const chunk of process.stdin) {
    bytes += Buffer.byteLength(chunk, 'utf8');
    if (bytes > MAX_BYTES) throw new Error('bounded rejection');
    text += chunk;
  }
  parse(text);
  process.stdout.write('OK\n');
} catch {
  process.stderr.write('Invalid TOML configuration\n');
  process.exitCode = 2;
}
```

Run the focused test again. Expected: all direct helper cases pass and rejected input is not echoed.

- [ ] **Step 5: Add PowerShell integration and lossless-splice RED tests**

In the same new test file, create OS-temp repository/cache/bridge fixtures and invoke the real configurator with `powershell.exe -NoProfile -ExecutionPolicy Bypass -File ... -AllowTestPaths`. Add assertions for:

```ts
const suffixes = [
  '\n\n# keep\n[model]\nprovider = "x"\n',
  '\r\n\r\n# keep\r\n[model]\r\nprovider = "x"\r\n',
  '\n[model]\nprovider = "[x]"',
];
```

For both an exact v1 managed block and the documented legacy block, assert `-Apply` changes only the owned substring and preserves the literal prefix/suffix bytes. Add end-of-file variants with no newline, LF, and CRLF. Add a malformed single-quoted string and invalid bare value before the managed block; snapshot repository/config/backup/bridge bytes and assert check and Apply both fail before any write.

Import the module directly in PowerShell fixtures to test `Invoke-CodexGraftTomlValidation` with a missing helper, an OS-temp helper that exits non-zero, one that prints unexpected success output, and one that exceeds a test timeout. Every case must throw the exact generic error without including fixture input.

- [ ] **Step 6: Run the integration test and record RED**

Run:

```powershell
node --import tsx --test test/windows-app-toml-recovery.test.ts
```

Expected: FAIL because the old scanner accepts malformed TOML, the module lacks `Invoke-CodexGraftTomlValidation`, and managed replacement changes separator bytes.

- [ ] **Step 7: Implement the bounded PowerShell wrapper**

Add `Invoke-CodexGraftTomlValidation` to `CodexGraft.Project.psm1`. Resolve `node.exe` with `Get-Command -CommandType Application`; resolve and validate the helper as a non-reparse regular file inside `scripts/windows`; start it with `System.Diagnostics.ProcessStartInfo` using redirected stdin/stdout/stderr and no shell; drain output asynchronously; close stdin; wait at most 5 seconds; kill a timed-out child; accept only exit `0`, stdout `OK`, and empty stderr. Catch all errors and throw only `Invalid TOML configuration`.

Keep optional `ValidatorPath` and `TimeoutMilliseconds` parameters bounded for direct tests: a non-default validator path is accepted only when it resolves under the OS temporary directory, and timeout must be an integer from 50 through 5000. Do not expose these seams on `Configure-CodexGraftProject.ps1`.

- [ ] **Step 8: Replace the scanner and repair the half-open span**

Delete `Test-CodexGraftTomlStructure`. At the start of `Get-CodexGraftConfigState`, call `Invoke-CodexGraftTomlValidation -Text $Text`.

For both managed and legacy candidates, calculate:

```powershell
$rawSpan = $Text.Substring($start, $end - $start)
$span = $rawSpan.TrimEnd("`r", "`n")
$end -= ($rawSpan.Length - $span.Length)
```

Return that `$end`. In the configurator splice, use `$block.TrimEnd("`r", "`n")` when replacing an existing block so the preserved suffix supplies the original separator bytes. Leave the existing append formatting rule unchanged. After `$new` is composed, call `Invoke-CodexGraftTomlValidation -Text $new` before computing mutation state and before `ShouldProcess`.

- [ ] **Step 9: Reach PowerShell integration GREEN and retain old coverage**

Run:

```powershell
node --import tsx --test test/windows-app-toml-recovery.test.ts test/windows-app-bridge.test.ts
powershell.exe -NoProfile -Command "[void][scriptblock]::Create((Get-Content -Raw scripts/windows/CodexGraft.Project.psm1)); [void][scriptblock]::Create((Get-Content -Raw scripts/windows/Configure-CodexGraftProject.ps1))"
pwsh.exe -NoProfile -Command "[void][scriptblock]::Create((Get-Content -Raw scripts/windows/CodexGraft.Project.psm1)); [void][scriptblock]::Create((Get-Content -Raw scripts/windows/Configure-CodexGraftProject.ps1))"
```

Expected: recovery and original bridge suites pass; both PowerShell parsers exit 0.

- [ ] **Step 10: Add package-contract RED tests**

Update `test/codex-package-validator.test.ts` fixture so its package has `files: ['scripts', ...]`, exact dependency `{ 'smol-toml': '1.7.1' }`, and a copied `scripts/windows/validate-codex-toml.mjs`. Add two tests: one changes the dependency to `^1.7.1`, and one removes the helper. Each must produce a specific validator error.

Run:

```powershell
node --import tsx --test test/codex-package-validator.test.ts
```

Expected: FAIL because the validator does not enforce the new package contract.

- [ ] **Step 11: Implement package validation and reach package GREEN**

Extend the package `files` allowlist requirement with `scripts`. Require exact dependency `1.7.1`. Use `lstat` on `scripts/windows/validate-codex-toml.mjs` and reject missing, non-file, or symbolic-link entries. Do not import `smol-toml` in `validate-codex-package.mjs`, so the packaged validator still runs in its dependency-free fixture.

Run the package test again and then:

```powershell
node scripts/validate-codex-package.mjs .
```

Expected: all package tests pass and the real package reports no errors.

- [ ] **Step 12: Run release-level verification**

Run fresh commands:

```powershell
node --check scripts/windows/validate-codex-toml.mjs
npx.cmd tsc -p tsconfig.json --noEmit
npm.cmd run build
npm.cmd test
node scripts/validate-codex-package.mjs .
npm.cmd pack --ignore-scripts --dry-run --json
npm.cmd audit --audit-level=high
npm.cmd audit signatures
git diff --check
```

Inspect package JSON and prove it contains `package/scripts/windows/validate-codex-toml.mjs`. Run a scoped grep proving product code contains no `smol-toml` `stringify` call and a scoped secret-pattern scan over the task diff. Record exact pass/fail counts and any registry limitation honestly in the task report.

- [ ] **Step 13: Commit explicit Task 2A files**

Stage only the eight task files listed above, confirm no generated tarball or fingerprint is staged, and commit:

```powershell
git add -- scripts/windows/validate-codex-toml.mjs test/windows-app-toml-recovery.test.ts scripts/windows/CodexGraft.Project.psm1 scripts/windows/Configure-CodexGraftProject.ps1 scripts/validate-codex-package.mjs test/codex-package-validator.test.ts package.json package-lock.json
git diff --cached --check
git commit -m "fix(codex): validate project TOML losslessly" -m "Release-Note-RU: Настройка Graft теперь проверяет весь TOML и не меняет посторонние строки Codex App."
```

- [ ] **Step 14: Independent review gate**

Generate a review package from the Task 2A base through its final commit. The reviewer must separately verdict specification compliance and code quality, with particular attention to stdin/output bounds, child-process timeout/cleanup, helper containment, fail-before-write behavior, exact dependency/package shipping, LF/CRLF/EOF preservation, and absence of whole-document serialization. Any Critical or Important finding enters the bounded five-round fix loop before original Gate 0.5 Task 2 can be marked complete.
