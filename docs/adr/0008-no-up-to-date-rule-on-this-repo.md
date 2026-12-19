# 8. No up-to-date rule on this repo

Status: Accepted

Date: 2026-12-12

## Context

The `baseline` ruleset of this repo can require each PR branch to be up to date with `main` before a merge. A user account owns this repo, so GitHub gives it no merge queue. With the rule on, each merge blocks every other open PR until someone updates its branch. Each update runs CI one more time. Authors then race to merge first.

## Decision

The `baseline` ruleset of this repo keeps `strict_required_status_checks_policy` set to `false`. Do not turn it on again. The `Tests` workflow runs on each push to `main`, so a break between two PRs shows on `main` after the merge.

## Consequences

Each PR merges when its own checks pass, with no forced update. Two PRs that pass apart can break `main` together. The next push to `main` shows the break, and a fix PR repairs it.

This ADR is about this repo only. [ADR 12](0012-up-to-date-rule-off-by-default.md) turns the rule off by default in a target repo.

## Evidence

- The owner turned the rule off on 2026-12-10. The rule went back on by mistake, and the owner turned it off again on 2026-12-12.
- The up-to-date risk in [Existing repos](../existing-repos.md).
