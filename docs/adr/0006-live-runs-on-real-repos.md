# 6. Live runs on real repos

Status: Accepted

Date: 2026-12-10

## Context

The unit tests make no calls to GitHub, so they cannot show how the command acts on a real repo.

## Decision

The [Integration workflow](https://github.com/jeremywhiteford/repo-baseline/actions/workflows/integration.yml) runs the command on a new public repo for each scenario. COMPATIBILITY.md keeps only the latest result for each scenario, and names no private repo. A link in COMPATIBILITY.md gives the full table at an earlier tag.

## Consequences

The workflow starts only by hand, so a PR does not run it. It needs the secret `REPO_BASELINE_INTEGRATION_TOKEN`.

## Evidence

- [COMPATIBILITY.md](../../COMPATIBILITY.md#results).
- Commits `52c3e68` (#116) and `102a4fd` (#121).
