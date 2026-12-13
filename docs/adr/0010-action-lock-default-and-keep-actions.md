# 10. Lock the actions by default, and skip the lock with `--keep actions`

Status: Accepted

Date: 2026-12-13

## Context

A run locks the Actions permissions of the repo. The repo then allows only actions that GitHub owns, and each action must be pinned to a full commit SHA. The command skips the lock when a workflow on the default branch breaks these rules.

A new repo has no workflows, so the first run always sends the lock. A CI workflow that the owner adds later with `actions/checkout@v4` or with a third-party action then does not start. The owner can find the cause only in the GitHub settings.

## Decision

The lock stays the default. A tag such as `v4` can move to other code, and a third-party action runs with the workflow token. The lock stops both risks on each repo that the command runs on.

`--keep actions` skips the two action lock writes: `PUT repos/{repo}/actions/permissions` and `PUT repos/{repo}/actions/permissions/selected-actions`. The workflow token permissions write still goes out. The plan names the kept setting, as it does for each other `--keep` value.

The README warns about the lock in the quickstart for a new repo. [What it changes](../what-it-changes.md#allow-another-action) gives the steps to allow another action.

## Consequences

A new repo gets the strict Actions permissions with no option. An owner who wants third-party actions must give `--keep actions` on each run, or change the setting in GitHub after the run.

`--keep actions` does not remove a lock that an earlier run sent. The command does not store the kept settings, so a run without `--keep actions` sends the lock again when no workflow breaks the rules.

## Evidence

- [AGENTS.md](../../AGENTS.md#writes) links "A run with `--keep actions` sends neither action lock write" to its test.
- [ADR 9](0009-ruleset-first-and-actions-policy.md) gives the order of the action lock writes and the HTTP 409 case.
