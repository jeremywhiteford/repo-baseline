# 7. A fake `gh` in the unit tests

Status: Accepted

Date: 2026-12-08

## Context

The command reads and writes a GitHub repo through the `gh` CLI. A test that calls GitHub needs a token, a real repo and the network, and it changes that repo. The unit tests must run on each PR with none of these.

## Decision

The tests give `run()` a fake `gh` that answers from fixed routes. The fake records each call, so a test can check which writes a run sends. The tests make no calls to GitHub. AGENTS.md links each guarantee to the test that proves it.

## Consequences

No test compares the fake routes with the real GitHub API. A route can return a response that GitHub never sends, and the tests still pass. The live runs on real repos cover that gap.

A call with no route gets a 404 for a read and a success for a write. A test that leaves out a route therefore reads the resource as missing.

## Evidence

- [AGENTS.md](../../AGENTS.md#guarantees) lists each guarantee and its test, and names the claim that has no test.
- [Run the tests](../../README.md#run-the-tests) gives the test command.
- Commit `dbc7db2` added `fakeGh` in `test/run.test.mjs` with the first release of the command.
