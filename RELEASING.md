# Release process

Each release has a version in `package.json`, a tag `vX.Y.Z` on one commit of `main`, and a GitHub release. The README install command uses the tag. A test fails when the tag in the README command and the version in `package.json` are different.

For a security release, follow the [maintainer advisory workflow](docs/security-advisories.md). Merge all related fixes before the release, then update and publish each advisory manually after you verify the release.

## Tag protection

The `release-tags` ruleset applies to `refs/tags/v*`. It blocks the update and the deletion of a tag, and it has no bypass. A person can make a new tag. While the ruleset is active, nobody can move or delete a tag, so a tag always points to the same commit.

## Immutable releases and attestations

The repo uses immutable releases from 2026-12-10. After GitHub publishes a release, nobody can change the tag or the assets of that release.

GitHub signs an attestation for each release that it publishes. The attestation names the tag and the commit of the tag. [Verify the release before you run it](docs/security.md#verify-the-release-before-you-run-it) names the first release with an attestation.

Step 9 verifies the attestation with `gh release verify`. That step needs GitHub CLI 2.83.0 or later. The other steps, and the CLI itself, work with an older `gh`. Before 2.83.0, `gh release verify` reads only the `release/v0.1` attestation format. The attestations of this repo use `release/v0.2`, so an older `gh` reports `no attestations for tag`. Run `gh --version` to show the installed version.

## Steps

Replace `X.Y.Z` with the new version. [ADR 11](docs/adr/0011-version-policy.md) gives the changes that need a major, a minor or a patch release.

1. Open a PR that sets `version` in `package.json` to `X.Y.Z`.
2. In the same PR, change each install command in `README.md`, `RECOVERY.md` and `docs/` to `#vX.Y.Z`. Also change these version strings to `vX.Y.Z`:
   - The two `gh release verify` commands in `docs/security.md`.
   - The `#vX.Y.Z` tag in the prose of [Pin the version](docs/security.md#pin-the-version) and of the README quickstart.
   - The `Release vX.Y.Z verified!` output in `docs/security.md`.

   Do not change the commands in `docs/real-run.md`. They show the release that made the recorded output.

   Do not change the `blob/vX.Y.Z/...#L` links in `docs/adr/`. Each link points to a source line at the tag that the ADR names.

3. Merge the PR.
4. Get the commit SHA of the merge:

   ```sh
   SHA=$(gh pr view <number> -R jeremywhiteford/repo-baseline --json mergeCommit --jq .mergeCommit.oid)
   ```

5. Make a draft release on that commit. The command stops before it makes the draft when `SHA` is not a full commit SHA:

   ```sh
   printf '%s\n' "$SHA" | grep -Eqx '[0-9a-f]{40}' &&
     gh release create vX.Y.Z -R jeremywhiteford/repo-baseline --draft --target "$SHA" --title vX.Y.Z --notes "Version X.Y.Z, commit $SHA." --generate-notes
   ```

6. Make sure that the draft targets the commit. The command must show `match`:

   ```sh
   TARGET=$(gh release view vX.Y.Z -R jeremywhiteford/repo-baseline --json targetCommitish --jq .targetCommitish) &&
     test "$TARGET" = "$SHA" && echo match
   ```

   If the command fails, delete the draft with `gh release delete vX.Y.Z -R jeremywhiteford/repo-baseline --yes`, and start again at step 4. A draft is not immutable.

7. Publish the draft:

   ```sh
   gh release edit vX.Y.Z -R jeremywhiteford/repo-baseline --draft=false
   ```

8. Make sure that the tag points to the commit. The command must show `match`:

   ```sh
   TAGGED=$(gh api repos/jeremywhiteford/repo-baseline/git/ref/tags/vX.Y.Z --jq .object.sha) &&
     test "$TAGGED" = "$SHA" && echo match
   ```

9. Make sure that GitHub verifies the attestation of the release, and that the attestation names the merge commit. The command must show `match`:

   ```sh
   ATTESTED=$(gh release verify vX.Y.Z -R jeremywhiteford/repo-baseline --format json --jq '.verificationResult.statement.subject[] | select(.uri) | .digest.sha1') &&
     test "$ATTESTED" = "$SHA" && echo match
   ```

   If step 8 or step 9 fails, do not announce the release. The release is immutable, so you cannot fix the tag. Make a new patch release instead.

10. Make sure that the install command runs the release. The command must show `X.Y.Z`:

    ```sh
    npx github:jeremywhiteford/repo-baseline#vX.Y.Z --version
    ```

11. Make sure that the published tag accepts each documented command. On an up-to-date `main`, run the tests. The `Checked tags` line must show `vX.Y.Z`:

    ```sh
    git fetch --tags && node --test test/cli-options.test.mjs
    ```

    Before the release, `test/cli-options.test.mjs` checks the `vX.Y.Z` commands on the packed candidate. It does not check the tag, because the tag does not exist yet. The test fails when another tag in the README is missing, or when it checks no tag.

12. Do the steps in [Check a new release](#check-a-new-release). Update the table in [COMPATIBILITY.md](COMPATIBILITY.md) with the tag, the date, and the result.

Do steps 4 to 11 immediately after the merge. Until the tag exists, the README command on `main` fails.

## Steps for an existing repo

Use a repo that you own. Steps 1 to 3 change nothing.

1. Save the state with [step 1 of RECOVERY.md](RECOVERY.md#1-save-the-state-before-the-run). Do not do step 1.13, the real run.
2. Run the command with `--dry-run`, and read the plan.
3. Run the command with `--compare`. Make sure that the state did not change.
4. Run the command two times without `--dry-run`. Compare the state with the state from step 1.
5. On a repo with a ruleset, run the command with `--reset --dry-run`, and read each removal.

## Check a new release

After each release, add the tag, the date, and the result to the table in [COMPATIBILITY.md](COMPATIBILITY.md). Remove the row that the new result replaces.

1. Run the **Integration** workflow from the Actions tab. The [scenarios](test/integration/README.md) need the secret `REPO_BASELINE_INTEGRATION_TOKEN` in the `integration` environment. Approve the run as a required reviewer of the environment.
2. Make a new private repo, and a new org repo with a second ruleset. Do the [steps for an existing repo](#steps-for-an-existing-repo) on each repo. Delete both repos after the check.
3. Do the steps in [Verify the release before you run it](docs/security.md#verify-the-release-before-you-run-it).

## Release notes

The `--generate-notes` flag lists the title of each PR that merged after the last release. The PR titles follow Conventional Commits, so each line tells a user what changed. Read the notes on the release page, and remove each line that does not change the command for a user.
