# Codex App TOML Recovery Design

**Status:** approved by the user on 2026-08-13

**Scope:** recovery contour for Gate 0.5 Task 2 only. This design replaces the
hand-written TOML validator and closes lossless managed-block replacement. It
does not start benchmark Tasks 3-7 or P0-P3.

## 1. Outcome

`Configure-CodexGraftProject.ps1` must accept only a syntactically valid whole
Codex `config.toml`, identify one exact Graft-owned or documented legacy block,
and replace only that block. Every byte outside the owned span, including the
original LF or CRLF separators before the next table, must remain unchanged.

The configurator must keep its existing check-first, fail-closed, atomic-write,
ACL, reparse-point, rollback, and test-seam contracts.

## 2. Decision

Use the exact runtime dependency `smol-toml@1.7.1` through a small bundled Node
helper. The helper calls only `parse`; it never calls `stringify` and never
returns parsed configuration values to PowerShell. The existing PowerShell
owner remains responsible for recognizing and rendering the closed Graft
block.

This separates two responsibilities:

- `smol-toml` proves that the complete document is valid TOML;
- the lossless PowerShell editor locates and replaces only an exact owned span.

The dependency is pinned without a semver range in both `package.json` and the
authoritative npm lockfile.

## 3. Components and interfaces

### 3.1 Node validator

Create `scripts/windows/validate-codex-toml.mjs`.

Contract:

- reads the candidate TOML document from standard input as UTF-8;
- rejects input larger than 1 MiB before parsing;
- imports `parse` from `smol-toml` and performs validation only;
- exits `0` and prints exactly `OK` for valid input;
- exits non-zero and prints only a bounded generic diagnostic for invalid,
  oversized, or unreadable input;
- never prints TOML content, parsed values, paths, or a parser stack trace;
- has no filesystem or network access.

The helper remains a plain ESM file under `scripts/`, which is already included
in the npm package. `smol-toml@1.7.1` supports Node 18 or newer; Codex Graft's
existing product floor remains Node 20 or newer.

### 3.2 PowerShell validator bridge

`CodexGraft.Project.psm1` replaces `Test-CodexGraftTomlStructure` with a bounded
process wrapper that:

1. resolves `node.exe` as an application;
2. resolves the validator beside the installed Windows scripts and rejects a
   missing, reparse, non-file, or containment-escaping helper;
3. starts Node without an evaluated command string;
4. writes the TOML string to redirected standard input without creating a
   temporary config file;
5. enforces a 5-second timeout and terminates the child on timeout;
6. accepts only exit `0` plus the exact `OK` output;
7. maps every other outcome to the generic PowerShell error
   `Invalid TOML configuration`.

Check mode therefore remains zero-write.

### 3.3 Lossless owned-span editor

Whole-document validation runs before block classification. Block recognition
continues to be closed and exact: one v1 marker or the one documented legacy
shape, with no unknown keys, duplicate sections, foreign command, or ambiguous
subsection.

The span locator must return a half-open range `[Start, End)` whose `End` is the
first byte after the final owned non-line-ending character. It must not consume
any LF, CRLF, blank line, comment, or next table that follows the owned block.

Replacement rules:

- if a suffix exists, concatenate `prefix + renderedBlock.TrimEnd(CR, LF) +
  suffix`;
- if the owned block is at end of file, preserve whether the original document
  ended with no newline, LF, or CRLF;
- when appending a new block, retain the existing documented formatting rule;
- never normalize the whole file and never use a TOML serializer.

## 4. Data flow

```text
config.toml bytes
  -> bounded Node validator over stdin
  -> valid whole TOML
  -> exact owned/legacy block classifier
  -> half-open owned span
  -> byte-preserving splice
  -> validate complete candidate TOML again
  -> existing atomic write and re-read verification (Apply only)
```

The same validation and splice logic is used by check mode, `-WhatIf`, and
`-Apply`; only the final mutation remains guarded by `-Apply` and
`ShouldProcess`.

## 5. Error handling and compatibility

- Invalid TOML fails before bridge/config/backup mutation.
- Missing Node, missing dependency, missing helper, timeout, unexpected helper
  output, or non-zero exit all fail closed with a bounded message.
- Parser exceptions never expose the config body or internal stack.
- Valid TOML constructs that confused the old scanner, including brackets in
  strings, multiline strings, literal strings, quoted keys, inline tables, and
  arrays of tables, are accepted unless they conflict with the closed Graft
  ownership rules.
- Invalid single-quoted strings, malformed values, duplicate TOML keys/tables,
  and unterminated arrays/strings are rejected by whole-document parsing.
- The known upstream parser limitations for invalid UTF-8 and some invalid
  calendar dates do not weaken this configuration contract: PowerShell passes
  a .NET string, and Graft-owned fields contain no dates.

## 6. Security and supply chain

Trust boundaries are the untrusted project TOML and the newly introduced npm
runtime dependency.

Required controls:

- exact dependency pin `smol-toml: "1.7.1"` and committed lockfile integrity;
- install/tests use npm with lifecycle scripts disabled where already required;
- inspect the registry tarball, license, repository, Node engine, dependency
  graph, lifecycle scripts, signature, and provenance before the first install;
- verify the committed lockfile with `npm audit --audit-level=high` and
  `npm audit signatures` when the registry supports it;
- package validation requires the validator helper and the exact dependency;
- package dry-run must show the helper in the published tarball;
- the validator receives no path, environment dump, credentials, or network
  authority and returns no parsed data.

Reviewed registry metadata for `1.7.1`: BSD-3-Clause, zero runtime
dependencies, Node `>=18`, no install/prepare/postinstall script in the package,
registry signature present, and npm trusted-publisher SLSA provenance present.

## 7. Tests and acceptance

The recovery contour is accepted only when fresh evidence proves:

1. direct Node-helper tests accept representative valid TOML and reject
   malformed/oversized input without echoing it;
2. PowerShell integration rejects malformed single-quoted strings, invalid
   values, duplicate definitions, missing helper/dependency, unexpected output,
   and timeout before any write;
3. valid strings containing `[` or `]`, multiline/literal strings, inline
   tables, quoted keys, and arrays of tables are not rejected by the validator;
4. managed and legacy replacement preserve literal prefix and suffix bytes for
   LF, CRLF, multiple blank lines, comments, and end-of-file variants;
5. both the original and candidate whole documents are parsed, while
   `smol-toml.stringify` is absent from product code;
6. existing 25 Windows bridge tests remain green under PowerShell 5.1 and the
   installed PowerShell 7.x;
7. package validator, package dry-run, build, complete test suite, high-severity
   audit, signature audit, diff check, and scoped secret scan pass;
8. an independent reviewer reports no open Critical or Important finding.

After these gates pass, the original Gate 0.5 Task 2 is complete and work may
resume at Task 3. No P0-P3 work begins yet.

## 8. Files and release boundary

Expected recovery files:

- create `scripts/windows/validate-codex-toml.mjs`;
- modify `scripts/windows/CodexGraft.Project.psm1`;
- modify `scripts/windows/Configure-CodexGraftProject.ps1` only if the validator
  path or test seam must be threaded explicitly;
- modify `test/windows-app-bridge.test.ts`;
- modify `scripts/validate-codex-package.mjs` and
  `test/codex-package-validator.test.ts`;
- modify `package.json` and `package-lock.json`.

This recovery commit remains on `codex/codex-graft-product`. It does not push,
open or merge a pull request, tag, publish npm, modify the live Codex App
configuration, or start benchmark/P0 work.
