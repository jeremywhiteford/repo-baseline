# Maintain security advisories

This guide is for maintainers of `jeremywhiteford/repo-baseline`. [SECURITY.md](../SECURITY.md) explains how users report a vulnerability. Keep the report, discussion and fix in the private advisory until you are ready to disclose them.

## Prepare the private fix

1. Open the repo's Security tab, select Advisories, and create a draft security advisory, or open the draft from a private report. Record the impact, affected versions and reporter credit. Add only the collaborators who need access.
2. In the advisory's Development section (also labelled Collaborate on a patch), select Start a temporary private fork. Use the clone instructions on that page to create a local clone and a fix branch. Check the push remote before you push; it must be the temporary private fork.
3. Add the fix and a regression test. Run the full suite with both Node versions required by the `Tests` workflow, and record both results in the private PR:

   ```sh
   # Run once with Node 22 and once with Node 24.
   node --version
   node --test 'test/*.test.mjs'
   ```

   Use your version manager or another clean environment to switch between Node 22 and Node 24. Check the actual PR title before merging:

   ```sh
   node .github/scripts/check-conventional-title.mjs '<the exact PR title>'
   ```

   Also run the template formatting check in [CONTRIBUTING.md](../CONTRIBUTING.md#change-a-template-file) if you change a template. Record the results in the private PR.

4. Push the fix branch to the temporary private fork. Return to the advisory's Development section and select Compare & pull request. Confirm that the target is `jeremywhiteford/repo-baseline:main`. The PR is hosted under the private fork even though it targets the public repo. Use a Conventional Commits title and review the diff there.

GitHub Actions status checks do not run on PRs in temporary private forks. Run the checks locally before merging. [GitHub's private-fork guide](https://docs.github.com/en/code-security/tutorials/fix-reported-vulnerabilities/collaborate-in-a-fork) describes collaboration and merging.

## Merge and remove the temporary bypass

This repo's `baseline` ruleset requires `Conventional Commits` and `Tests`. If missing checks block the advisory merge, a repo admin can add a temporary bypass for the maintainer who will merge it.

1. Record the current bypass list and settings privately. In the public repo, open Settings, Rules, Rulesets, then `baseline`.
2. Under Bypass list, select Add bypass. Choose the narrowest available actor that covers the merging maintainer, such as the repository admin role. A role grants bypass to everyone with that role. Use For pull requests only if it permits the advisory merge; use Always allow only if that merge requires it. Save the ruleset. Keep its enforcement active and retain both required checks. [GitHub's ruleset guide](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository) explains the bypass options.
3. Return to the advisory page. Resolve conflicts and confirm that every open PR in its temporary fork is ready. GitHub merges the open PRs together, and multiple PRs targeting `main` in one temporary fork block the merge.
4. On the advisory page, select Merge pull request(s). Use this control rather than the ordinary PR page's merge control. Confirm that the fix reached the public repo's `main`. The merged fix is now public; finish the release and disclosure promptly.
5. After all advisory merges, remove the temporary bypass actor from `baseline` and save. Confirm that the bypass list matches the recorded list, enforcement is active, and `Conventional Commits` and `Tests` remain required. If you pause or abandon the merges, remove the temporary bypass before leaving.

Merging the fix leaves the advisory in draft. It does not publish or close the advisory, and users receive no vulnerability alert from a draft advisory.

## Release, then publish each advisory

1. After all related fixes reach `main`, follow [RELEASING.md](../RELEASING.md) to choose the version, publish the release and verify it. Confirm that the released commit contains every fix you plan to announce.
2. Edit each draft advisory. Check which released versions contain the vulnerability and set the affected version range from that evidence. Set Patched versions to the released version that contains that advisory's fix, using the version from `package.json`. Do not name an unreleased fix as a patched version. Several advisories can name the same patched version when that release fixes them all.
3. Check the description, impact, workarounds, credits and version fields. Include the release link and the steps users need to update. Complete any CVE request through the advisory if needed.
4. Select Publish advisory manually for each advisory, then confirm its public page has the correct affected and patched versions. A release does not update or publish advisories automatically. [GitHub's publication guide](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/fix-reported-vulnerabilities/publish-repository-advisory) covers publication and CVE requests.

GitHub deletes the temporary private fork when you publish the advisory. Remove local remotes and branches used for that fork when you no longer need them, and confirm that the temporary ruleset bypass is gone.
