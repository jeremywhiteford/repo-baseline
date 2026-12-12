# 7. A fake `gh` in the unit tests

Status: Accepted

Date: 2026-12-08

## Context

A test that calls GitHub needs a token, the network and a real repo, and it changes that repo.

## Decision

The tests give `run()` a fake `gh` that answers from fixed routes and records each call. AGENTS.md links each guarantee to its test.

## Consequences

No test compares the fake routes with the real GitHub API. The live runs cover that gap.

## Evidence

- [AGENTS.md](../../AGENTS.md#guarantees).
