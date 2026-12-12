# 3. A rerun keeps your settings

Status: Accepted

Date: 2026-12-10

## Context

The quickstart tells the owner to run the command two times. The first run opens the PR that adds the Conventional Commits workflow. The second run requires the check. Before this decision, the second run set the approvals to 0 and removed the custom checks and the merge queue.

## Decision

A rerun reads the installed `baseline` ruleset in [`keptRules`](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.12/src/rulesets.mjs#L142). It keeps each protection that the options of the run leave out. The kept values are the approvals, the checks, the other rules, the branch patterns, the merge queue parameters, the bypass actors and the enforcement. An option that the owner gives changes only its own setting. The plan shows the values that the rerun keeps.

## Consequences

To remove a check or a rule, the owner must give `--reset`. With `--reset`, the command makes the ruleset from the options of this run only. A dry run with `--reset` names each protection that the ruleset write removes.

## Evidence

- [Run it again](../existing-repos.md#run-it-again) lists the values that a rerun keeps.
- [Remove protections](../existing-repos.md#remove-protections) describes `--reset`.
- [The v0.3.5 branch pattern run](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.12/COMPATIBILITY.md#results) shows a live rerun that kept the branch patterns.
- Commit `7510ac6` (#78) made a rerun keep the installed protections and added `--reset`.
