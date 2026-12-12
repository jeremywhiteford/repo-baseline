# A real run

On 2026-12-10, release [v0.3.6](https://github.com/jeremywhiteford/repo-baseline/releases/tag/v0.3.6) (commit `11bf8c6`) ran on the public repo [jeremywhiteford/repo-baseline-demo](https://github.com/jeremywhiteford/repo-baseline-demo). The repo had only a README before the run. The steps follow the [Quickstart for a new repo](../README.md#quickstart-for-a-new-repo). To run the current release, use the commands in the quickstart.

1. Create the repo.

   ```sh
   gh repo create jeremywhiteford/repo-baseline-demo --public --add-readme
   ```

2. Run a dry run.

   ```sh
   npx github:jeremywhiteford/repo-baseline#v0.3.6 jeremywhiteford/repo-baseline-demo --dry-run
   ```

   <details>
   <summary>An excerpt of the plan of the dry run</summary>

   ```text
   Add in a PR: .github/workflows/conventional-commits.yml, .github/workflows/dependabot-auto-merge.yml, .github/scripts/check-conventional-title.mjs, .github/dependabot.yml, .github/pull_request_template.md, CONTRIBUTING.md, SECURITY.md
   PATCH repos/jeremywhiteford/repo-baseline-demo: allow_merge_commit: true -> false, allow_rebase_merge: true -> false, squash_merge_commit_title: COMMIT_OR_PR_TITLE -> PR_TITLE, squash_merge_commit_message: COMMIT_MESSAGES -> PR_BODY, delete_branch_on_merge: false -> true, has_wiki: true -> false, has_projects: true -> false
   PUT repos/jeremywhiteford/repo-baseline-demo/automated-security-fixes: enabled: false -> true
   PUT repos/jeremywhiteford/repo-baseline-demo/actions/permissions {"enabled":true,"allowed_actions":"selected","sha_pinning_required":true}
   PATCH repos/jeremywhiteford/repo-baseline-demo/code-scanning/default-setup {"state":"configured"}
   The Conventional Commits check is not required yet. Merge the baseline PR, then run again.
   ```

   </details>

3. Run the command without `--dry-run`. The run applies the settings, the actions permissions, the security features, and the `baseline` ruleset. It puts the 7 files in [PR #1](https://github.com/jeremywhiteford/repo-baseline-demo/pull/1).

   ```sh
   npx github:jeremywhiteford/repo-baseline#v0.3.6 jeremywhiteford/repo-baseline-demo
   ```

4. Merge PR #1 after the `Conventional Commits` check passes.

   ```sh
   gh pr merge repo-baseline --squash -R jeremywhiteford/repo-baseline-demo
   ```

5. Run the same command again. The plan shows `no change` for each setting. The run adds the `Conventional Commits` check to the ruleset and turns on auto-merge.

   ```sh
   npx github:jeremywhiteford/repo-baseline#v0.3.6 jeremywhiteford/repo-baseline-demo
   ```

6. Read the ruleset. The [ruleset page](https://github.com/jeremywhiteford/repo-baseline-demo/rules/29258486) shows the same rules.

   ```sh
   gh api repos/jeremywhiteford/repo-baseline-demo/rulesets/29258486
   ```

   <details>
   <summary>The required check in the response after the second run</summary>

   ```json
   {
     "type": "required_status_checks",
     "parameters": {
       "strict_required_status_checks_policy": true,
       "do_not_enforce_on_create": false,
       "required_status_checks": [
         {
           "context": "Conventional Commits",
           "integration_id": 15368
         }
       ]
     }
   }
   ```

   </details>

After the run, the repo README came in through [PR #2](https://github.com/jeremywhiteford/repo-baseline-demo/pull/2). That PR merged only after the required `Conventional Commits` check passed.
