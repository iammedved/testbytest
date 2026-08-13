# Releasing

The `release.yml` workflow is manual only. Supply an existing, exact
`vMAJOR.MINOR.PATCH` tag. The workflow checks out that tag, requires Node 24 and
npm 11.5.1 or newer, and requires the tag version to match both `package.json`
and `.codex-plugin/plugin.json`.

It installs with `npm ci --ignore-scripts`, then builds, tests, and audits. It
packs with `npm pack --ignore-scripts`, validates the plugin, built CLI, and
Windows lifecycle files, calculates a SHA-256 checksum, and passes that exact
artifact between jobs.

`publish-npm` is a separately protected `npm-release` environment. Configure
npm trusted publishing for `@iammedved/codex-graft` before approving it. The
job has no `NPM_TOKEN`: npm exchanges the GitHub Actions OIDC identity for a
short-lived publish credential and publishes only the verified tarball with
provenance. Restrict the environment to the intended maintainers and require
approval in GitHub.

Only after a successful npm publish does the separate GitHub-release job create
or update the GitHub Release and attach the same `.tgz` plus its `.sha256` file.
It does not create the tag. Upstream synchronization never invokes this
workflow and cannot publish, tag, release, or merge anything.

## Release checklist

1. Merge the reviewed change normally and ensure `main` is green.
2. Create and push the exact version tag through the protected release process.
3. Configure npm trusted publishing with this repository, workflow filename,
   and `npm-release` environment; do not add an `NPM_TOKEN` secret.
4. Start **release** from the repository UI and enter the same exact tag.
5. Approve only the `npm-release` environment after checking the prepared
   artifact/version evidence.
6. Confirm the npm provenance and GitHub Release checksum after completion.
