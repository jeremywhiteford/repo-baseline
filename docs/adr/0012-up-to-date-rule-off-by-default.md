# 12. The up-to-date rule is off by default

Status: Accepted

Date: 2026-12-18

## Context

Until v0.5.0, the `baseline` ruleset of a target repo required each PR branch to be up to date with the default branch before a merge. [ADR 8](0008-no-up-to-date-rule-on-this-repo.md) turned the rule off on this repo for these reasons:

- Each merge blocks every other open PR until someone updates its branch.
- Each branch update runs CI one more time.
- Authors race to merge first.

The same costs apply to a target repo with no merge queue. From v1.0.0, [ADR 11](0011-version-policy.md) makes a change to a default rule a major change. The decision must come before v1.0.0.

## Decision

A first run and a run with `--reset` set `strict_required_status_checks_policy` to `false`. The `--strict-checks` option sets it to `true`. A rerun keeps the installed value, as [ADR 3](0003-rerun-keeps-your-settings.md) says.

A merge queue still sets the value to `false`, because the queue tests each PR on the latest default branch. With a merge queue, `--strict-checks` changes nothing, and the plan gives a note. The setting needs a required check. A first run requires no check until the baseline PR merges, so the plan tells the user to give `--strict-checks` again on the next run.

## Consequences

Each PR merges when its own checks pass. Two PRs that pass apart can break the default branch together. The next CI run on the default branch shows the break.

A repo from an earlier release keeps the rule on after a rerun. To turn it off, give `--reset`, or change the ruleset in GitHub.

## Evidence

- The owner turned the rule off on this repo on 2026-12-10, and again on 2026-12-12.
- The tests [a first run leaves the up-to-date setting of the required checks off](../../test/run.test.mjs) and [a first run with the strict checks flag turns on the up-to-date setting](../../test/run.test.mjs).
