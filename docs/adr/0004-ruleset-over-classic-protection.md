# 4. Use a ruleset instead of classic branch protection

Status: Accepted

Date: 2026-12-08

## Context

A target repo can already have classic branch protection and other rulesets. The command must add its rules and leave those as they are.

## Decision

[`rulesetBody()`](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.12/src/settings.mjs#L114) makes one ruleset named `baseline`, with no bypass. Each run updates it by name. The command never writes classic branch protection. GitHub applies all the rules together, and the plan names the other protections.

## Consequences

A private repo on the GitHub Free plan gets no ruleset. The strictest rule wins, so another rule can block a merge that `baseline` allows.

## Evidence

- [Existing repos and monorepos](../existing-repos.md) and [Public and private repos](../what-it-changes.md#public-and-private-repos).
