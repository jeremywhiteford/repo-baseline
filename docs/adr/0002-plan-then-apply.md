# 2. Plan, then apply

Status: Accepted

Date: 2026-12-09

## Context

The plan compared each request with the repo, and showed `no change` for each request that GitHub already matched. But the apply loop sent each request in the original list. A repo that matched the baseline still got 10 writes. A user could not trust the plan to tell what a real run does.

## Decision

The command reads the current value of each request one time. The plan and the real run use the same result. The plan shows `no change` for each request that GitHub already matches. A real run sends only the other requests, through [`needsWrite`](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.12/src/run.mjs#L178). A repo with the full baseline gets no write.

## Consequences

If GitHub refuses to read a current value, the command counts the request as a change and sends it. A refused read never counts as a match. A run can then send a write that changes nothing on GitHub.

A rerun is safe, because it writes only what differs. A failed request names the steps that succeeded and the steps that remain, and a rerun finishes the work.

## Evidence

- [Run it again](../existing-repos.md#run-it-again) describes what a rerun sends.
- [AGENTS.md](../../AGENTS.md#guarantees) links the guarantee "A real run sends only the writes that the plan shows as a change" to its test.
- Commit `17cb972` (#65) made a real run skip each request that the plan shows as `no change`.
