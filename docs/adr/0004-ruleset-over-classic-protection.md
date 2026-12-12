# 4. Use a ruleset instead of classic branch protection

Status: Accepted

Date: 2026-12-08

## Context

The command must protect the default branch of the target repo. A repo can already have classic branch protection and other rulesets. The command must apply its rules and leave the rules of the owner as they are.

## Decision

[`rulesetBody()`](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.12/src/settings.mjs#L114) makes one ruleset named `baseline` on the default branch. A new ruleset has no bypass, so it applies to admins too. Each run finds the ruleset by name and updates it, and keeps its bypass actors. The command does not write classic branch protection. Classic branch protection and other rulesets stay, and GitHub applies them together with the `baseline` ruleset. The plan names each check that classic branch protection requires, and each other active ruleset on the default branch.

## Consequences

A private repo on the GitHub Free plan gets no ruleset. On that repo, the command applies the other settings and files, and leaves out Dependabot auto-merge. The owner must run the command again after an upgrade of the plan.

When several rules apply to one branch, the strictest rule wins. A rule in classic branch protection can block a merge that the `baseline` ruleset allows.

## Evidence

- [Existing repos and monorepos](../existing-repos.md) lists the risks of a run on a repo with other protections.
- [Public and private repos](../what-it-changes.md#public-and-private-repos) describes the private repo on the Free plan.
- Commit `dbc7db2` made the `baseline` ruleset in the first release of the command.
