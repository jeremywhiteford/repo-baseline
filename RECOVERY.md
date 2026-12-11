# Recover a repo after a run

A real run changes the settings of the repo and the `baseline` ruleset during the run. It also opens the baseline PR with the missing files. This runbook tells you how to save the state of a repo before a run, and how to restore that state after the run.

Do step 1 before the run. Without the saved files, you cannot know the values to restore.

The steps use `gh` and `jq` in bash or zsh. They cover each write that release v0.3.6 and release v0.3.7 send. The [rehearsal](#rehearsal-evidence) used release v0.3.6.

## The writes of a run

The CLI sends only the writes that the plan does not show as `no change`. Each write below has a restore step.

| Write | When the CLI sends it | Restore step |
|---|---|---|
| Commit, branch `repo-baseline`, and the baseline PR | The repo does not have each template file | [Step 8](#8-close-the-baseline-pr-before-it-merges) or [step 9](#9-revert-the-baseline-pr-after-it-merges) |
| `PATCH repos/<repo>` with the merge, wiki and Projects settings | Always, without the fields that `--keep` keeps | [Step 4](#4-restore-the-repo-settings) |
| `PUT .../vulnerability-alerts` | Always | [Step 5](#5-restore-the-security-settings) |
| `PUT .../automated-security-fixes` | The repo has no Renovate config | [Step 5](#5-restore-the-security-settings) |
| `PUT .../actions/permissions/workflow` | Always | [Step 6](#6-restore-the-actions-permissions) |
| `PUT .../actions/permissions` and `.../selected-actions` | No workflow breaks the action rules | [Step 6](#6-restore-the-actions-permissions) |
| `PATCH repos/<repo>` with `security_and_analysis` | Public repo | [Step 5](#5-restore-the-security-settings) |
| `PUT .../private-vulnerability-reporting` | Public repo | [Step 5](#5-restore-the-security-settings) |
| `PATCH .../code-scanning/default-setup` | Public repo | [Step 5](#5-restore-the-security-settings) |
| `POST .../rulesets` or `PUT .../rulesets/<id>` | The repo allows rulesets | [Step 7](#7-restore-the-ruleset) |
| `PATCH repos/<repo>` with `allow_auto_merge` | A ruleset or classic branch protection requires a check | [Step 4](#4-restore-the-repo-settings) |

The CLI reads the classic branch protection, but it does not write it.

## 1. Save the state before the run

1. Set the repo name. Use your own repo in place of `owner/repo`.

   ```sh
   R=owner/repo
   ```

2. Make a folder for the saved files, and go into it.

   ```sh
   mkdir before && cd before
   ```

3. Save the repo settings.

   ```sh
   gh api repos/$R > repo.json
   ```

4. Save the list of rulesets.

   ```sh
   gh api repos/$R/rulesets > rulesets.json
   ```

5. Save each ruleset of the repo in full. The list shows only a summary, so get each ruleset by its id. An organization ruleset has the source type `Organization`, and this command skips it.

   ```sh
   for id in $(gh api repos/$R/rulesets --jq '.[] | select(.source_type == "Repository") | .id'); do
     gh api repos/$R/rulesets/$id > ruleset-$id.json
   done
   ```

6. Save the classic branch protection of the default branch. The error `Branch not protected (HTTP 404)` means that the branch has no classic protection.

   ```sh
   gh api repos/$R/branches/$(gh api repos/$R --jq .default_branch)/protection > protection.json
   ```

7. Save the state of the vulnerability alerts. GitHub gives HTTP 204 when the alerts are on, and HTTP 404 when they are off.

   ```sh
   gh api repos/$R/vulnerability-alerts --silent && echo enabled > vulnerability-alerts.txt || echo disabled > vulnerability-alerts.txt
   ```

8. Save the state of the automated security fixes.

   ```sh
   gh api repos/$R/automated-security-fixes > automated-security-fixes.json
   ```

9. Save the Actions permissions and the workflow token permissions.

   ```sh
   gh api repos/$R/actions/permissions > actions-permissions.json
   gh api repos/$R/actions/permissions/workflow > workflow-permissions.json
   ```

10. Save the list of allowed actions. When the repo allows all actions, GitHub gives HTTP 409 and the file holds the error.

    ```sh
    gh api repos/$R/actions/permissions/selected-actions > selected-actions.json
    ```

11. On a public repo, save the private vulnerability reporting state and the CodeQL default setup.

    ```sh
    gh api repos/$R/private-vulnerability-reporting > private-vulnerability-reporting.json
    gh api repos/$R/code-scanning/default-setup > code-scanning-default-setup.json
    ```

12. Go back to the parent folder.

    ```sh
    cd ..
    ```

13. Do the run, and save its output.

    ```sh
    npx github:jeremywhiteford/repo-baseline#v0.3.7 $R 2>&1 | tee run.txt
    ```

## 2. Find the changes that the run made

1. Read `run.txt`. A line `Opened <url>` gives the baseline PR. The last line `Applied the baseline to <repo>.` shows that each write succeeded.

2. If the run stopped, find the line `Applied:` in `run.txt`. It names the writes that succeeded. The line `Not applied:` names the writes that GitHub did not get. You do not have to restore a write that GitHub did not get.

3. Make a folder named `after`. Then do steps 3 to 11 of [step 1](#1-save-the-state-before-the-run) again in that folder.

4. Compare each saved file with the new file. `jq -S` sorts the keys, so that `diff` shows one field on each line.

   ```sh
   for f in before/*.json; do
     n=$(basename $f)
     [ -f after/$n ] && diff <(jq -S . $f) <(jq -S . after/$n) > /dev/null || echo "Changed: $n"
   done
   ls after | grep ruleset-
   ```

5. Show the changes of one file.

   ```sh
   diff <(jq -S . before/repo.json) <(jq -S . after/repo.json)
   ```

6. Compare the vulnerability alerts state.

   ```sh
   diff before/vulnerability-alerts.txt after/vulnerability-alerts.txt
   ```

GitHub changes some fields by itself. Do not restore them:

- `pushed_at` and `updated_at` in `repo.json`.
- `updated_at` of a ruleset, and the `id` of a ruleset that the run made.
- `use_squash_pr_title_as_default` in `repo.json`. GitHub sets it from `squash_merge_commit_title`.
- `selected_actions_url` in `actions-permissions.json`. GitHub adds it when the repo allows only selected actions.
- The extra `secret_scanning_*` fields in `security_and_analysis`. GitHub adds them when secret scanning is on.

## 3. Stop auto-merge on each open PR

Do this step first. When you remove a required check, GitHub merges each PR that has auto-merge on, even when a check of the PR failed. The rehearsal showed this result, see [case B](#case-b-recover-after-the-baseline-pr-merges).

1. List the open PRs that have auto-merge on.

   ```sh
   gh pr list -R $R --state open --json number,autoMergeRequest --jq '.[] | select(.autoMergeRequest != null) | .number'
   ```

2. Turn off auto-merge on each PR in the list. Use the PR number in place of `<number>`.

   ```sh
   gh pr merge <number> --disable-auto -R $R
   ```

3. If the ruleset has a merge queue, wait until the queue is empty. You can also remove each PR from the queue on its PR page. The rehearsal did not use a merge queue.

## 4. Restore the repo settings

The CLI changes only these fields of the repo: `allow_squash_merge`, `allow_merge_commit`, `allow_rebase_merge`, `squash_merge_commit_title`, `squash_merge_commit_message`, `delete_branch_on_merge`, `has_wiki`, `has_projects` and `allow_auto_merge`.

1. Send the saved values of these fields.

   ```sh
   jq '{allow_squash_merge, allow_merge_commit, allow_rebase_merge, squash_merge_commit_title, squash_merge_commit_message, delete_branch_on_merge, has_wiki, has_projects, allow_auto_merge}' before/repo.json | gh api -X PATCH repos/$R --input -
   ```

## 5. Restore the security settings

1. On a public repo, send the saved secret scanning and push protection states.

   ```sh
   jq '{security_and_analysis: (.security_and_analysis | {secret_scanning, secret_scanning_push_protection})}' before/repo.json | gh api -X PATCH repos/$R --input -
   ```

2. If `before/automated-security-fixes.json` shows `"enabled": false`, turn off the automated security fixes. Do this before you turn off the alerts.

   ```sh
   gh api -X DELETE repos/$R/automated-security-fixes
   ```

3. If `before/vulnerability-alerts.txt` shows `disabled`, turn off the vulnerability alerts.

   ```sh
   gh api -X DELETE repos/$R/vulnerability-alerts
   ```

4. If `before/private-vulnerability-reporting.json` shows `"enabled": false`, turn off private vulnerability reporting.

   ```sh
   gh api -X DELETE repos/$R/private-vulnerability-reporting
   ```

5. If `before/code-scanning-default-setup.json` shows `"state": "not-configured"`, turn off the CodeQL default setup.

   ```sh
   gh api -X PATCH repos/$R/code-scanning/default-setup -f state=not-configured
   ```

## 6. Restore the Actions permissions

1. Send the saved Actions permissions.

   ```sh
   jq '{enabled, allowed_actions, sha_pinning_required}' before/actions-permissions.json | gh api -X PUT repos/$R/actions/permissions --input -
   ```

2. If `before/actions-permissions.json` shows `"allowed_actions": "selected"`, send the saved list of allowed actions.

   ```sh
   jq '{github_owned_allowed, verified_allowed, patterns_allowed}' before/selected-actions.json | gh api -X PUT repos/$R/actions/permissions/selected-actions --input -
   ```

3. Send the saved workflow token permissions. An organization can forbid write permissions. Then GitHub gives HTTP 409, and the value was `read` before the run.

   ```sh
   jq '{default_workflow_permissions, can_approve_pull_request_reviews}' before/workflow-permissions.json | gh api -X PUT repos/$R/actions/permissions/workflow --input -
   ```

## 7. Restore the ruleset

1. Get the id of the `baseline` ruleset.

   ```sh
   ID=$(gh api repos/$R/rulesets --jq '.[] | select(.name == "baseline" and .source_type == "Repository") | .id')
   ```

2. If the `before` folder has no `ruleset-$ID.json`, the run made the ruleset. Delete it.

   ```sh
   gh api -X DELETE repos/$R/rulesets/$ID
   ```

3. If the `before` folder has `ruleset-$ID.json`, send the saved ruleset back. First remove the fields that GitHub sets: `id`, `node_id`, `source`, `source_type`, `_links`, `created_at`, `updated_at` and `current_user_can_bypass`. GitHub refuses a PUT that has them.

   ```sh
   jq 'del(.id, .node_id, .source, .source_type, ._links, .created_at, .updated_at, .current_user_can_bypass)' before/ruleset-$ID.json | gh api -X PUT repos/$R/rulesets/$ID --input -
   ```

After the PUT, GitHub can give the rules in a different order. The rules, the bypass actors and the branch patterns are the same.

## 8. Close the baseline PR before it merges

1. Get the number of the baseline PR.

   ```sh
   gh api "repos/$R/pulls?head=${R%%/*}:repo-baseline&state=open" --jq '.[] | select(.title == "ci: add the repo baseline") | .number'
   ```

2. Close the PR. Use the PR number in place of `<number>`.

   ```sh
   gh api -X PATCH repos/$R/pulls/<number> -f state=closed
   ```

3. Delete the `repo-baseline` branch. Delete it only when the baseline PR came from it.

   ```sh
   gh api -X DELETE repos/$R/git/refs/heads/repo-baseline
   ```

## 9. Revert the baseline PR after it merges

The revert PR removes the template files. Two things can block its merge:

- A required check that the revert PR cannot pass. A rerun after the merge requires the `Conventional Commits` check. The revert PR removes the workflow of that check, so the check never reports, and GitHub blocks the merge.
- A rule of the `baseline` ruleset. For example, the ruleset allows only squash merge.

Use this order, so that no rule blocks the revert PR:

1. Do [step 3](#3-stop-auto-merge-on-each-open-pr) to stop auto-merge on each open PR.

2. Do [step 4](#4-restore-the-repo-settings) to restore the repo settings. This step also turns off auto-merge for the repo.

3. Do [step 7](#7-restore-the-ruleset) to delete or restore the `baseline` ruleset. This step removes the required checks of the baseline.

4. Get the merge commit of the baseline PR. Use the PR number in place of `<number>`.

   ```sh
   gh api repos/$R/pulls/<number> --jq .merge_commit_sha
   ```

5. In a clone of the repo, make a branch from the default branch. Use the name of the default branch in place of `main`.

   ```sh
   git switch -c revert-baseline origin/main
   ```

6. Revert the merge commit. Use the SHA from substep 4 in place of `<sha>`.

   ```sh
   git revert --no-edit <sha>
   ```

7. Push the branch.

   ```sh
   git push origin revert-baseline
   ```

8. Open the revert PR. Give it a title that the checks of the repo accept.

   ```sh
   gh pr create -R $R --head revert-baseline --title "revert: remove the repo baseline files" --body "Reverts the baseline PR."
   ```

9. Merge the revert PR after its checks pass. Use a merge method that the restored settings allow.

10. Do [step 5](#5-restore-the-security-settings) and [step 6](#6-restore-the-actions-permissions).

## 10. Changes that need separate handling

The steps above restore each setting and the ruleset. These changes need more work:

- **Dependabot security PRs.** With automated security fixes on, Dependabot can open one PR for each known vulnerability. List them with `gh pr list -R $R --author app/dependabot`. Close each PR that you do not want.
- **Dependabot version updates.** After the merge, `.github/dependabot.yml` starts a weekly update job for GitHub Actions. The revert PR removes the file. Close each open Dependabot PR that the job opened.
- **The Dependabot auto-merge workflow.** After the merge, `.github/workflows/dependabot-auto-merge.yml` turns on auto-merge on each Dependabot PR for GitHub Actions. Do step 3 again for each Dependabot PR. The revert PR removes the workflow.
- **CodeQL results.** The CodeQL default setup runs an analysis on the default branch and on each PR. Step 5 stops new analyses, but the old analyses and their alerts stay. Delete the analyses with the command below. Run it again until GitHub gives `no analysis found`. GitHub lets you delete the last analysis of each category only after the analyses that came before it.

  ```sh
  for id in $(gh api repos/$R/code-scanning/analyses --paginate --jq '.[] | select(.deletable) | .id'); do
    gh api -X DELETE "repos/$R/code-scanning/analyses/$id?confirm_delete=true" --silent
  done
  ```

- **Secret scanning alerts.** When secret scanning was on, GitHub can find a secret and open an alert. The alert stays after step 5. Read each alert on the Security tab, and rotate each real secret.
- **Private vulnerability reports.** A report that a researcher sent stays as a draft security advisory after step 5. Read each one on the Security tab.
- **The merge queue.** A run with `--merge-queue` adds a merge queue to the ruleset. Step 7 removes it. Do step 3 first, so that no PR is in the queue.
- **The history.** The closed and merged PRs, the commits and the workflow runs stay in the history of the repo.
- **A second run.** Do not run the CLI again on the repo. A run applies the baseline again.

## Rehearsal evidence

The rehearsal ran on 2026-12-11 on the disposable public repo `Flagstaff-Websites/repo-baseline-test-recovery-bb7272`, which an organization owns. The repo held a small Node project with one test, the `Test` workflow with a `Tests` job, and synthetic content only. All runs used release v0.3.6, gh 2.106.1, jq 1.8.2 and Node 26.13.0. The excerpts below come from `diff` on the files of step 1, sorted by `jq -S`. They leave out tokens, node ids and emails.

Before the rehearsal, the repo had settings that differ from the baseline: wiki on, merge commit and rebase merge allowed, branch delete on merge off, vulnerability alerts off, and a ruleset named `fixture` with the `non_fast_forward` rule.

### Case A: recover before the baseline PR merges

The run used `--check Tests`, so it also turned on auto-merge. It made the `baseline` ruleset 29310150 and opened PR #1.

After the run, compared with the saved files:

```text
== repo.json
<   "allow_auto_merge": false,
>   "allow_auto_merge": true,
<   "allow_merge_commit": true,
<   "allow_rebase_merge": true,
>   "allow_merge_commit": false,
>   "allow_rebase_merge": false,
<   "delete_branch_on_merge": false,
>   "delete_branch_on_merge": true,
<   "has_wiki": true,
>   "has_wiki": false,
<   "squash_merge_commit_message": "COMMIT_MESSAGES",
<   "squash_merge_commit_title": "COMMIT_OR_PR_TITLE",
>   "squash_merge_commit_message": "PR_BODY",
>   "squash_merge_commit_title": "PR_TITLE",
== actions-permissions.json
<   "allowed_actions": "all",
>   "allowed_actions": "selected",
<   "sha_pinning_required": false
>   "sha_pinning_required": true
== automated-security-fixes.json
<   "enabled": false,
>   "enabled": true,
== code-scanning-default-setup.json
<   "state": "not-configured",
>   "state": "configured",
== private-vulnerability-reporting.json
<   "enabled": false
>   "enabled": true
== vulnerability-alerts.txt
< disabled
> enabled
Only after: ruleset-29310150.json
```

The diff of `repo.json` also showed secret scanning and push protection as `enabled`. The recovery used steps 4, 5, 6, 7 and 8. After the recovery, the only differences were the fields that GitHub sets:

```text
== repo.json
<   "pushed_at": "2026-12-11T18:49:11Z",
>   "pushed_at": "2026-12-11T18:52:31Z",
<   "updated_at": "2026-12-11T18:49:15Z",
>   "updated_at": "2026-12-11T18:52:33Z",
```

### Case B: recover after the baseline PR merges

The run used `--check Tests` and opened PR #2. The rehearsal merged PR #2, then ran the CLI again. The second run added the `Conventional Commits` check to the `baseline` ruleset 29310401.

The revert PR #3, opened before the ruleset changed, was blocked. Its `Tests` check passed, but the `Conventional Commits` check never reported:

```text
{"mergeStateStatus":"BLOCKED","mergeable":"MERGEABLE"}
X Pull request #3 is not mergeable: the base branch policy prohibits the merge.
```

The rehearsal also opened PR #4 with a failing test and turned on auto-merge for it. The recovery deleted the ruleset 11 seconds before it turned off auto-merge for the repo. In that time, GitHub merged PR #4 with its failed check:

```text
Tests                 fail  5s
{"merged":true,"merged_at":"2026-12-11T18:56:55Z","merged_by":"<account>","state":"closed"}
```

Because of this result, step 3 comes first. After the ruleset change, PR #3 showed `"mergeStateStatus":"CLEAN"` and merged. A second PR removed the failing test of PR #4. After the recovery, the files of the default branch matched the files before the run, and the settings matched except for the fields that GitHub sets:

```text
== repo.json
<   "pushed_at": "2026-12-11T18:52:31Z",
>   "pushed_at": "2026-12-11T19:00:37Z",
<   "updated_at": "2026-12-11T18:52:33Z",
>   "updated_at": "2026-12-11T18:56:48Z",
```

### Case C: restore a `baseline` ruleset that was there before the run

Before the run, the rehearsal made a `baseline` ruleset 29311030 with an admin bypass, the extra include `refs/heads/release/*`, signed commits and 1 approval. The run used `--reset`, and the plan named the removals:

```text
Removes from the baseline ruleset: rule required_signatures, pull_request.required_approving_review_count (1 -> 0), pull_request.dismiss_stale_reviews_on_push (true -> false), include refs/heads/release/*
```

The recovery used steps 4 to 8, with the PUT of step 7. After the recovery, the ruleset had the same bypass actor, branch patterns and rules. Only the order of the rules and `updated_at` changed:

```text
== ruleset-29311030.json
<       "type": "required_signatures"
...
>       "type": "required_signatures"
<   "updated_at": "2026-12-11T13:01:16.869-06:00"
>   "updated_at": "2026-12-11T13:02:26.127-06:00"
```

After the three cases, the repo had 10 CodeQL analyses. Two runs of the delete loop in step 10 deleted all of them. The third run gave `no analysis found`.

### Step 3: stop auto-merge before the ruleset change

The rehearsal added a ruleset that requires `Tests`, and opened PR #7 with a failing test and auto-merge on. Step 3 turned off auto-merge. Then the rehearsal deleted the ruleset. PR #7 stayed open:

```text
{"auto":false,"number":7}
{"auto_merge":null,"merged":false,"state":"open"}
```
