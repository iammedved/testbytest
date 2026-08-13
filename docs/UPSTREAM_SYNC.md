# Upstream synchronization

`upstream-sync.yml` checks `https://github.com/NanoNets/Graft.git` `main` every
day at 17:03 UTC and can also be started manually without inputs. It runs only
for `iammedved/testbytest` on `main`.

The workflow fetches the fixed upstream commit, classifies its changed paths,
creates a normal local merge candidate, and verifies that candidate on Linux
and Windows. Installation uses `npm ci --ignore-scripts`; the candidate is then
built, tested, and audited in the disposable runner.

If there is no upstream change, it performs no mutation. A merge conflict,
verification failure, changed base/upstream SHA, or an existing sync branch
with another tree fails closed. The workflow never uses force-push, rebase, or
hard reset.

After all checks succeed it may push only `automation/upstream-sync` and create
or update a **draft** pull request. It never merges the pull request, creates a
tag, creates a release, or publishes npm. The pull request body contains only
the risk level and aggregate file counts; it does not render upstream paths.

## One-time GitHub setup

Before enabling the schedule, create these repository labels exactly (the
workflow only verifies and applies them; it never creates labels):

- `sync-risk-low`
- `sync-risk-medium`
- `sync-risk-high`

Protect `main` and require normal review/checks. Also protect
`automation/upstream-sync` so the GitHub Actions token can make a normal branch
update, while branch-protection rules still prevent direct merge to `main`.
Configure Actions permissions so this workflow can receive its declared,
job-scoped permissions; no PAT, OIDC identity, or stored upstream credential is
required.

Review every draft as an ordinary upstream change. In particular, high-risk
paths include workflows, MCP/plugin configuration, skills, host integrations,
Windows scripts, package metadata, and unknown paths.
