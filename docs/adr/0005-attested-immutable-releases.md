# 5. Attested and immutable releases

Status: Accepted

Date: 2026-12-10

## Context

The command runs with admin access to a repo. A user must be able to check that the code they run is the code of the release. The maintainer chose between a tag signing key and the GitHub release features.

## Decision

The repo uses GitHub immutable releases and release attestations, and no tag signing key. From v0.3.3, GitHub signs an attestation for each release. Nobody can move the tag or change the assets of a published release. The README gives a walkthrough: `gh release verify` checks the release, and the next command runs the attested commit SHA.

## Consequences

The quickstart command uses the `#vX.Y.Z` tag and checks no attestation. A user who wants the check must follow the longer walkthrough.

The check needs GitHub CLI 2.83.0 or later. A user with an older `gh` cannot verify the release.

A release that ships with an error stays as it is. The fix goes in a new release. For example, the v0.3.11 tag points to a commit where `package.json` shows `0.3.10`, so the next release became 0.3.12.

## Evidence

- [Verify the release before you run it](../security.md#verify-the-release-before-you-run-it) gives the walkthrough.
- [RELEASING.md](../../RELEASING.md#immutable-releases-and-attestations) names v0.3.3 as the first release with an attestation.
- Commit `28ded8c` (#115) added the verification walkthrough and the release step.
