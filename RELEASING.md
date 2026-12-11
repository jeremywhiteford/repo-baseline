# Release process

Each release has a version in `package.json`, a tag `vX.Y.Z` on one commit of `main`, and a GitHub release. The README install command uses the tag. A test fails when the tag in the README command and the version in `package.json` are different.

## Tag protection

The `release-tags` ruleset applies to `refs/tags/v*`. It blocks the update and the deletion of a tag, and it has no bypass. A person can make a new tag. While the ruleset is active, nobody can move or delete a tag, so a tag always starts the same commit.

## Immutable releases and attestations

The repo uses immutable releases from 2026-12-10. After GitHub publishes a release, nobody can change the tag or the assets of that release.

GitHub signs an attestation for each release that it publishes. The attestation names the tag and the commit of the tag. v0.3.3 is the first release with an attestation. The releases before v0.3.3 have no attestation, and nobody can add one.

Step 7 verifies the attestation with `gh release verify`. That step needs GitHub CLI 2.83.0 or later. The other steps, and the CLI itself, work with an older `gh`. Before 2.83.0, `gh release verify` reads only the `release/v0.1` attestation format. The attestations of this repo use `release/v0.2`, so an older `gh` reports `no attestations for tag`. Run `gh --version` to show the installed version.

## Steps

Replace `X.Y.Z` with the new version.

1. Open a PR that sets `version` in `package.json` to `X.Y.Z`.
2. In the same PR, change the README install command to `#vX.Y.Z`. Also change the two `gh release verify` commands in the README to `vX.Y.Z`. In the `Engineering decisions` section, change the tag in each source line link to `vX.Y.Z`. Make sure that each line number still points to the code that the link names. Do not change the commands in the `A real run` section. They show the release that made the recorded output.
3. Merge the PR.
4. Get the commit SHA of the merge:

   ```sh
   SHA=$(gh pr view <number> -R jeremywhiteford/repo-baseline --json mergeCommit --jq .mergeCommit.oid)
   ```

5. Make the tag and the release on that commit:

   ```sh
   gh release create vX.Y.Z -R jeremywhiteford/repo-baseline --target "$SHA" --title vX.Y.Z --notes "Version X.Y.Z, commit $SHA." --generate-notes
   ```

6. Make sure that the tag points to the commit. The command must show the same SHA:

   ```sh
   gh api repos/jeremywhiteford/repo-baseline/git/ref/tags/vX.Y.Z --jq .object.sha
   ```

7. Make sure that GitHub verifies the attestation of the release, and that the attestation names the merge commit. The command must show `match`:

   ```sh
   ATTESTED=$(gh release verify vX.Y.Z -R jeremywhiteford/repo-baseline --format json --jq '.verificationResult.statement.subject[] | select(.uri) | .digest.sha1') &&
     test "$ATTESTED" = "$SHA" && echo match
   ```

   If the command fails, do not announce the release. The release is immutable, so you cannot fix the tag. Make a new patch release instead.

8. Make sure that the install command starts the release. The command must show `X.Y.Z`:

   ```sh
   npx github:jeremywhiteford/repo-baseline#vX.Y.Z --version
   ```

9. Make sure that the published tag accepts each README command, and that each source line link in the README points to its code. On an up-to-date `main`, run the tests. The `Checked tags` line must show `vX.Y.Z`:

   ```sh
   git fetch --tags && node --test test/cli-options.test.mjs test/readme.test.mjs
   ```

   The line link test runs only when the tag is in the local clone. Before the tag exists, the test skips.

10. Do the steps in [Check a new release](COMPATIBILITY.md#check-a-new-release). Update the table in [COMPATIBILITY.md](COMPATIBILITY.md) with the tag, the date, and the result.

Do steps 4 to 9 immediately after the merge. Until the tag exists, the README command on `main` fails.

Before the release, the test checks the `vX.Y.Z` commands on the packed candidate. The test does not check the tag, because the tag does not exist yet. The test fails when another tag in the README is missing, or when it checks no tag.

## Release notes

The `--generate-notes` flag lists the title of each PR that merged after the last release. The PR titles follow Conventional Commits, so each line tells a user what changed. Read the notes on the release page, and remove each line that does not change the command for a user.
