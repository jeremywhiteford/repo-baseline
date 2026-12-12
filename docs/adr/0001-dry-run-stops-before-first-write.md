# 1. A dry run stops before the first write

Status: Accepted

Date: 2026-12-08

## Context

The command runs with admin access to a repo. It changes the repo settings, writes the `baseline` ruleset, and opens a PR. An owner needs to see these changes before the command makes them. The first commit of the command gave the `--dry-run` option, which shows the files and the API requests and changes nothing.

## Decision

In `run()`, the line [`if (options.dryRun) return`](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.12/src/run.mjs#L176) is the boundary. The code before it reads the repo, makes the plan, and shows the plan. The code after it opens the PR and sends the writes. A dry run and a real run use the same code up to this line, so they show the same plan.

## Consequences

A dry run reads the same state as a real run. It reads the rulesets, the classic branch protection, the workflows and the security settings. Some of these reads need admin access, so a dry run also needs admin access to the repo.

A change that adds a write must put the write after the boundary. A change that adds a read before the boundary must not change the repo.

## Evidence

- [AGENTS.md](../../AGENTS.md#guarantees) links the guarantee "A dry run sends no write" to its test.
- [The live apply boundary](../../AGENTS.md#the-live-apply-boundary) tells contributors where the boundary is.
- Commit `dbc7db2` added the `--dry-run` option and the return before the first write.
