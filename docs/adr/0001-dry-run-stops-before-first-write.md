# 1. A dry run stops before the first write

Status: Accepted

Date: 2026-12-08

## Context

The command runs with admin access, and an owner must see each change before it happens.

## Decision

In `run()`, the line [`if (options.dryRun) return`](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.13/src/run.mjs#L223) is the boundary. The code before it reads the repo and shows the plan. The code after it writes. A dry run and a real run share the code up to this line, so they show the same plan.

## Consequences

A dry run reads the same state as a real run, so it also needs admin access. Each new write must go after the boundary.

## Evidence

- [AGENTS.md](../../AGENTS.md#guarantees) links "A dry run sends no write" to its test.
