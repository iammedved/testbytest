# Windows lifecycle

The scripts under `scripts/windows` support Windows PowerShell 5.1. They never modify state unless `-Apply` is present. `-WhatIf` also remains non-mutating. The production state root is `%LOCALAPPDATA%\CodexGraft`; test-root parameters exist for the test suite and are not user-facing installation paths.

Without `-Apply`, `Update-CodexGraft.ps1` performs a bounded HTTPS check of the fixed `iammedved/testbytest` latest stable GitHub Release. It accepts only the exact package-plus-`.sha256` asset tuple for the release tag, validates the checksum-file format, reads an already verified local state when present, and reports whether the version is newer. It does not download the package, write state, activate Codex, or apply an update. Metadata, missing assets, checksum drift, or malformed local state fail closed.

GitHub Releases are expected to provide a `.tgz` and matching `.sha256` only after the release workflow has been configured and approved. Verify the version and lowercase SHA-256 before an apply operation. The updater validates archive paths and package manifests before storing a package.

```powershell
# Check only: no writes and no Codex activation.
.\scripts\windows\Install-CodexGraft.ps1
.\scripts\windows\Update-CodexGraft.ps1

# Install one verified release package. Substitute actual release values.
.\scripts\windows\Install-CodexGraft.ps1 -Apply -PackageFile D:\Downloads\codex-graft-0.1.0.tgz -ExpectedSha256 <verified-lowercase-sha256> -Version 0.1.0

# Roll back only to the prior locally verified package.
.\scripts\windows\Update-CodexGraft.ps1 -Apply -Rollback

# Render the scheduled-task XML without registering it.
.\scripts\windows\Register-CodexGraftUpdater.ps1 -OutputXml

# Register or remove only the product-owned task.
.\scripts\windows\Register-CodexGraftUpdater.ps1 -Apply
.\scripts\windows\Unregister-CodexGraftUpdater.ps1 -Apply
```

`-ActivateCodex` is optional and requires `-Apply` plus an existing absolute `-CodexPath`; it invokes the supported CLI boundary, not configuration-file edits. Otherwise activate manually after installation:

```powershell
codex plugin marketplace add <absolute-package-dir>
codex plugin add codex-graft@codex-graft-community
```

Registration creates `\CodexGraft\CodexGraft-Check` for the current user with `InteractiveToken`, `LeastPrivilege`, and `PT72H`. It calls the updater with no `-Apply`; the task performs the same verified release-metadata check and never performs a background Apply. Registration/unregistration refuse a foreign task rather than replacing or removing it.

Do not run test-state or test-task-store flags outside the automated tests. Do not manually edit `%LOCALAPPDATA%\CodexGraft\state.json`, unpacked package directories, Codex config, or Codex plugin caches.
