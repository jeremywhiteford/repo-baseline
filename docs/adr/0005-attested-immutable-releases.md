# 5. Attested and immutable releases

Status: Accepted

Date: 2026-12-10

## Context

A user must be able to check that the code they run is the code of the release.

## Decision

The repo uses GitHub immutable releases and release attestations, and no tag signing key. From v0.3.3, GitHub signs an attestation for each release, and nobody can move a release tag.

## Consequences

The quickstart command checks no attestation. The check needs GitHub CLI 2.83.0 or later. A bad release stays, and the fix goes in a new release, as v0.3.12 did for v0.3.11.

## Evidence

- [Verify the release before you run it](../security.md#verify-the-release-before-you-run-it).
- Commit `28ded8c` (#115).
