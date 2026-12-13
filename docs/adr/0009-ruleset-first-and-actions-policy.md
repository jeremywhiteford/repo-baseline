# 9. Write the ruleset first, and skip the action lock on HTTP 409

Status: Accepted

Date: 2026-12-13

## Context

A real run sent the `baseline` ruleset after the Actions, secret scanning, private vulnerability reporting and CodeQL writes. When one of these writes failed, the run stopped before the ruleset. Each rerun failed at the same write, but the error told the user to run the command again.

An organization or enterprise policy can control the Actions permissions of a repo. GitHub then answers HTTP 409 to `PUT repos/{repo}/actions/permissions` and to `PUT repos/{repo}/actions/permissions/selected-actions`. Each rerun stopped at the action lock.

## Decision

The command sends the writes in this order:

1. The repo settings, the Dependabot alerts and the Dependabot security updates.
2. The `baseline` ruleset.
3. The workflow token permissions and the action lock.
4. Auto-merge, when a check is required.
5. Secret scanning, private vulnerability reporting and CodeQL, on a public repo.

The baseline PR steps stay before all of these writes.

When GitHub answers HTTP 409 to an action lock write, the command skips both action lock writes. It prints a note about the policy, sends the other writes, and exits with code 0. A 409 on any other write still stops the run.

## Consequences

A failed optional write leaves the ruleset in place. Auto-merge goes on only after the workflow token permissions and the action lock, so auto-merge never comes before the read-only token.

The dry run does not show the policy note. `GET repos/{repo}/actions/permissions` has no field that shows an organization or enterprise policy, so only the write can find it. On a repo under such a policy, each real run prints the note again.

## Evidence

- [AGENTS.md](../../AGENTS.md#writes) links "The ruleset write comes before the Actions and security writes" and "An HTTP 409 on an action lock write does not stop the run" to their tests.
- [RECOVERY.md](../../RECOVERY.md#the-writes-of-a-run) gives the writes in the new order.
