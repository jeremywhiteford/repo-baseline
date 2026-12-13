# 3. A rerun keeps your settings

Status: Accepted

Date: 2026-12-10

## Context

The quickstart runs the command two times. The second run reset the approvals to 0 and removed custom checks and the merge queue.

## Decision

A rerun reads the installed `baseline` ruleset in [`keptRules`](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.13/src/rulesets.mjs#L161) and keeps each protection that the run options leave out. An option changes only its own setting.

## Consequences

To remove a check or a rule, the owner must give `--reset`. `--reset` also drops the approvals, the branch patterns, the bypass actors, and each other kept rule that the run options leave out. It sets the enforcement to `active`.

## Evidence

- [Run it again](../existing-repos.md#run-it-again) and [Remove protections](../existing-repos.md#remove-protections).
- Commit `7510ac6` (#78).
