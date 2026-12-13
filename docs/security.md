# Security

## Pin the version

The `#v0.3.13` tag pins the command to one release. The `release-tags` ruleset blocks each change to a release tag. While the `release-tags` ruleset is active, the tag points to the same commit. The [releases page](https://github.com/jeremywhiteford/repo-baseline/releases) gives the commit of each release. To run one commit, put its full SHA after the `#`. Do not use `#v0.3.11`. The v0.3.11 tag points to the wrong commit, so use v0.3.12 or later.

## Verify the release before you run it

GitHub signs an attestation for each release that names the tag and its commit. v0.3.3 is the first release with an attestation. The steps need GitHub CLI 2.83.0 or later.

1. Show the version of `gh`. If it is older than 2.83.0, use the [install instructions](https://github.com/cli/cli#installation) to upgrade it.

   ```sh
   gh --version
   ```

2. Verify the release. The command shows `Release v0.3.13 verified!`.

   ```sh
   gh release verify v0.3.13 -R jeremywhiteford/repo-baseline
   ```

3. Do a dry run of the commit that the attestation names. If the verification fails, `npx` does not start.

   ```sh
   SHA=$(gh release verify v0.3.13 -R jeremywhiteford/repo-baseline --format json --jq '.verificationResult.statement.subject[] | select(.uri) | .digest.sha1') &&
     test ${#SHA} -eq 40 &&
     npx github:jeremywhiteford/repo-baseline#$SHA owner/repo --dry-run
   ```

The attestation shows what GitHub published. It does not show who wrote the code.

## What the title check trusts

- The title workflow runs the title script from the base revision of the PR. A PR cannot change the check of its own title.
- The first PR that adds the workflow runs the script from the PR. The check is not required on that PR.
- The workflow file comes from the PR, so a PR can skip or remove the check. Review each change to `.github/workflows/` before you merge it.

## Why pin actions to a SHA

The owner of an action can move a tag such as `@v4` to different code. In March 2025, an attacker moved the tags of `tj-actions/changed-files`, and the action printed secrets into build logs. Nobody can change the code of a commit SHA. Dependabot keeps the pinned SHAs up to date.
