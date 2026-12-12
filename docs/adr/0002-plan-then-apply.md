# 2. Plan, then apply

Status: Accepted

Date: 2026-12-09

## Context

The plan showed `no change` for requests that GitHub already matched, but a real run still sent every request.

## Decision

The command reads each current value one time, and the plan and the real run use that result. A real run sends only the requests that [`needsWrite`](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.13/src/run.mjs#L224) marks as a change.

## Consequences

If GitHub refuses a read, the command sends the request. A rerun writes only what differs, so it can finish a stopped run.

## Evidence

- [AGENTS.md](../../AGENTS.md#guarantees) links "A real run sends only the writes that the plan shows as a change" to its test.
- Commit `17cb972` (#65).
