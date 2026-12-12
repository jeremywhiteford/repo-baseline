# 4. Use a ruleset instead of classic branch protection

Status: Accepted

Date: 2026-12-08

## Context

A target repo can already have classic branch protection and other rulesets. The command must add its rules and leave those as they are.

## Decision

[`rulesetBody()`](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.13/src/settings.mjs#L114) makes one ruleset named `baseline`. A first run gives it no bypass actor, and a rerun keeps the installed bypass actors. Each run updates it by name. The command never writes classic branch protection. GitHub applies all the rules together. The plan names each other ruleset on the default branch, and the classic branch protection when it requires a check.

## Consequences

A private repo on the GitHub Free plan gets no ruleset. The strictest rule wins, so another rule can block a merge that `baseline` allows.

## Evidence

- [Existing repos and monorepos](../existing-repos.md) and [Public and private repos](../what-it-changes.md#public-and-private-repos).
