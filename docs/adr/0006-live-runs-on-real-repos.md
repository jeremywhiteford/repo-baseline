# 6. Live runs on real repos

Status: Accepted

Date: 2026-12-10

## Context

The unit tests use a fake `gh` and make no calls to GitHub. The compatibility matrix was manual. A user could not see which repo types the command ran on, or with which release.

## Decision

The [Integration workflow](https://github.com/jeremywhiteford/repo-baseline/actions/workflows/integration.yml) runs the real command on real repos. It creates a new public repo for each scenario. COMPATIBILITY.md gives the release, the date, and the result of each live run. It also names the options that no run tested. The file uses scenario descriptions only, and names no private repo or organization.

## Consequences

The workflow starts only by hand, so a PR does not run it. A change can pass the unit tests and break on GitHub until the next live run. The default unit suite stays offline.

Each live run needs the repo secret `REPO_BASELINE_INTEGRATION_TOKEN`. Without it, the workflow stops with an error.

## Evidence

- [COMPATIBILITY.md](../../COMPATIBILITY.md#results) gives the results of the live runs.
- [Integration run 48713570279](https://github.com/jeremywhiteford/repo-baseline/actions/runs/48713570279) is one run of the workflow.
- Commit `52c3e68` (#116) added the Integration workflow. Commit `102a4fd` (#121) added COMPATIBILITY.md on the same day.
