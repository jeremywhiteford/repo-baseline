# Recover a repo after a run

This runbook saves the state of a repo before a real run, and restores that state after the run.

Do step 1 before the run. Without the saved files, you cannot know the values to restore.

The steps use `gh` and `jq` in bash or zsh. They cover each write of releases v0.3.6 to v0.3.13, because these releases send the same set of writes. From v0.3.7, a rerun keeps the bypass actors and the enforcement of the installed ruleset. Step 7 restores the full saved ruleset, so the steps stay the same. The [rehearsal](#rehearsal-evidence) used v0.3.6.

## The writes of a run

The CLI sends only the writes that the plan does not show as `no change`.

| Write | When the CLI sends it | Restore step |
|---|---|---|
| Commit, branch `repo-baseline`, and the baseline PR | The repo does not have each template file | [Step 8](#8-close-the-baseline-pr-before-it-merges) or [step 9](#9-revert-the-baseline-pr-after-it-merges) |
| `PATCH repos/<repo>` with the merge, wiki and Projects settings | A value differs, without the fields that `--keep` keeps | [Step 4](#4-restore-the-repo-settings) |
| `PUT .../vulnerability-alerts` | The alerts are off | [Step 5](#5-restore-the-security-settings) |
| `PUT .../automated-security-fixes` | The fixes are off, and the repo has no Renovate config | [Step 5](#5-restore-the-security-settings) |
| `POST .../rulesets` or `PUT .../rulesets/<id>` | The repo allows rulesets, and the ruleset differs | [Step 7](#7-restore-the-ruleset) |
| `PUT .../actions/permissions/workflow` | A value differs | [Step 6](#6-restore-the-actions-permissions) |
| `PUT .../actions/permissions` and `.../selected-actions` | A value differs, and no workflow breaks the action rules. On HTTP 409 from an organization or enterprise policy, the CLI skips both writes and continues | [Step 6](#6-restore-the-actions-permissions) |
| `PATCH repos/<repo>` with `allow_auto_merge` | Auto-merge is off, and a ruleset or classic branch protection requires a check | [Step 4](#4-restore-the-repo-settings) |
| `PATCH repos/<repo>` with `security_and_analysis`, `PUT .../private-vulnerability-reporting`, and `PATCH .../code-scanning/default-setup` | Public repo, and a value differs | [Step 5](#5-restore-the-security-settings) |

Releases after v0.3.13 send the writes in the order of the table. The Actions and security writes are optional. If one of them fails, the ruleset is already in place. Auto-merge goes on only after the Actions writes. Earlier releases send the ruleset and `allow_auto_merge` after the other settings.

The CLI reads the classic branch protection, but it does not write it.

## 1. Save the state before the run

1. Set the repo name.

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

5. Save each repo ruleset in full. The loop skips organization rulesets.

   ```sh
   for id in $(gh api repos/$R/rulesets --jq '.[] | select(.source_type == "Repository") | .id'); do
     gh api repos/$R/rulesets/$id > ruleset-$id.json
   done
   ```

6. Save the classic branch protection of the default branch. `Branch not protected (HTTP 404)` means that it has none.

   ```sh
   gh api repos/$R/branches/$(gh api repos/$R --jq .default_branch)/protection > protection.json
   ```

7. Save the state of the vulnerability alerts.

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

10. Save the list of allowed actions. When the repo allows all actions, the file holds an HTTP 409 error.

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
    { npx github:jeremywhiteford/repo-baseline#v0.3.13 $R; } 2>&1 | tee run.txt
    ```

## 2. Find the changes that the run made

1. Read `run.txt`. The line `Opened <url>` gives the baseline PR. The last line `Applied <n> changes to <repo>.` shows that each write succeeded. The last line `Applied <n> of <total> changes to <repo>.` shows that the command skipped the action lock because of an organization or enterprise policy. If the run stopped before it opened the PR, `run.txt` has no line `Opened <url>`, but the `repo-baseline` branch can exist.

2. If the run stopped, the line `Applied:` names the writes that succeeded. You do not restore the writes on the line `Not applied:`. Both lines also name the PR writes: `POST git/trees`, `POST git/commits`, `POST git/refs` and `POST pulls`.

3. Make a folder named `after`, and go into it.

   ```sh
   mkdir after && cd after
   ```

4. Do steps 1.3 to 1.11 of [step 1](#1-save-the-state-before-the-run) again.

5. Go back to the parent folder.

   ```sh
   cd ..
   ```

6. List the changed files.

   ```sh
   for f in before/*.json; do
     n=$(basename $f)
     [ -f after/$n ] && diff <(jq -S . $f) <(jq -S . after/$n) > /dev/null || echo "Changed: $n"
   done
   ls after | grep ruleset-
   ```

7. Show the changes of one file.

   ```sh
   diff <(jq -S . before/repo.json) <(jq -S . after/repo.json)
   ```

8. Compare the vulnerability alerts state.

   ```sh
   diff before/vulnerability-alerts.txt after/vulnerability-alerts.txt
   ```

Do not restore the fields that GitHub sets by itself:

- `pushed_at`, `updated_at` and `use_squash_pr_title_as_default` in `repo.json`.
- `updated_at` of a ruleset, and the `id` of a ruleset that the run made.
- `selected_actions_url` in `actions-permissions.json`.
- The extra `secret_scanning_*` fields in `security_and_analysis`.

## 3. Stop auto-merge on each open PR

Do this step first. When you remove a required check, GitHub merges each PR that has auto-merge on, even when a check failed. The [rehearsal](#rehearsal-evidence) showed this.

1. List the open PRs that have auto-merge on.

   ```sh
   gh pr list -R $R --state open --json number,autoMergeRequest --jq '.[] | select(.autoMergeRequest != null) | .number'
   ```

2. Turn off auto-merge on each PR in the list.

   ```sh
   gh pr merge <number> --disable-auto -R $R
   ```

3. If the ruleset has a merge queue, wait until the queue is empty, or remove each PR from the queue on its PR page.

## 4. Restore the repo settings

1. Send the saved values of the fields that the CLI changes.

   ```sh
   jq '{allow_squash_merge, allow_merge_commit, allow_rebase_merge, squash_merge_commit_title, squash_merge_commit_message, delete_branch_on_merge, has_wiki, has_projects, allow_auto_merge}' before/repo.json | gh api -X PATCH repos/$R --input -
   ```

## 5. Restore the security settings

1. On a public repo, send the saved secret scanning and push protection states.

   ```sh
   jq '{security_and_analysis: (.security_and_analysis | {secret_scanning, secret_scanning_push_protection})}' before/repo.json | gh api -X PATCH repos/$R --input -
   ```

2. If `before/automated-security-fixes.json` shows `"enabled": false`, turn off the automated security fixes. Do this before step 5.3.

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

3. Send the saved workflow token permissions. HTTP 409 means that the organization forbids write permissions, and the value was `read` before the run.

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

3. If the `before` folder has `ruleset-$ID.json`, send the saved ruleset back without the fields that GitHub sets. GitHub refuses a PUT that has them.

   ```sh
   jq 'del(.id, .node_id, .source, .source_type, ._links, .created_at, .updated_at, .current_user_can_bypass)' before/ruleset-$ID.json | gh api -X PUT repos/$R/rulesets/$ID --input -
   ```

GitHub can give the restored rules in a different order. The rules themselves do not change.

## 8. Close the baseline PR before it merges

1. Get the number of the baseline PR.

   ```sh
   gh api "repos/$R/pulls?head=${R%%/*}:repo-baseline&state=open" --jq '.[] | select(.title == "ci: add the repo baseline") | .number'
   ```

2. Close the PR.

   ```sh
   gh api -X PATCH repos/$R/pulls/<number> -f state=closed
   ```

3. Delete the `repo-baseline` branch.

   ```sh
   gh api -X DELETE repos/$R/git/refs/heads/repo-baseline
   ```

## 9. Revert the baseline PR after it merges

The `baseline` ruleset can block the revert PR. For example, a rerun requires the `Conventional Commits` check, and the revert PR removes the workflow of that check. Use this order:

1. Do [step 3](#3-stop-auto-merge-on-each-open-pr).

2. Do [step 4](#4-restore-the-repo-settings). It also turns off auto-merge for the repo.

3. Do [step 7](#7-restore-the-ruleset). It removes the required checks of the baseline.

4. Get the merge commit of the baseline PR. The first command shows the number of the merged PR. Give that number to the second command.

   ```sh
   gh api "repos/$R/pulls?head=${R%%/*}:repo-baseline&state=closed" --jq '.[] | select(.title == "ci: add the repo baseline" and .merged_at != null) | .number'
   gh api repos/$R/pulls/<number> --jq .merge_commit_sha
   ```

5. In a clone of the repo, get the latest commits, and make a branch from the default branch.

   ```sh
   git fetch origin &&
     git switch -c revert-baseline "origin/$(gh repo view $R --json defaultBranchRef --jq .defaultBranchRef.name)"
   ```

6. Revert the merge commit.

   ```sh
   git revert --no-edit <sha>
   ```

7. Push the branch.

   ```sh
   git push origin revert-baseline
   ```

8. Open the revert PR with a title that the checks of the repo accept.

   ```sh
   gh pr create -R $R --head revert-baseline --title "revert: remove the repo baseline files" --body "Reverts the baseline PR."
   ```

9. Merge the revert PR after its checks pass. Use a merge method that the restored settings allow.

10. Do [step 5](#5-restore-the-security-settings) and [step 6](#6-restore-the-actions-permissions).

## 10. Changes that need separate handling

- **Dependabot PRs.** Automated security fixes and `.github/dependabot.yml` can open Dependabot PRs. List them with `gh pr list -R $R --author app/dependabot`, and close each one that you do not want.
- **The Dependabot auto-merge workflow.** It turns on auto-merge on Dependabot PRs until the revert merges. Do step 3 again for each Dependabot PR.
- **CodeQL results.** Step 5 stops new analyses, but the old analyses and alerts stay. Run the loop below until GitHub gives `no analysis found`. GitHub deletes the last analysis of a category only after the earlier ones.

  ```sh
  for id in $(gh api repos/$R/code-scanning/analyses --paginate --jq '.[] | select(.deletable) | .id'); do
    gh api -X DELETE "repos/$R/code-scanning/analyses/$id?confirm_delete=true" --silent
  done
  ```

- **Secret scanning alerts.** Each alert stays after step 5. Read each alert on the Security tab, and rotate each real secret.
- **Private vulnerability reports.** Each report stays as a draft security advisory. Read each one on the Security tab.
- **The merge queue.** Step 7 removes the queue that `--merge-queue` added. Do step 3 first.
- **The history.** The PRs, commits and workflow runs stay in the history of the repo.
- **A second run.** Do not run the CLI again. It applies the baseline again.

## Rehearsal evidence

<details>
<summary>The rehearsal on 2026-12-11 with release v0.3.6</summary>

The rehearsal used a disposable public organization repo with a small Node project and a `Tests` job. The tools were gh 2.106.1, jq 1.8.2 and Node 26.13.0. The excerpts come from `diff` on the files of step 1, without tokens, node ids and emails.

Before the rehearsal, the repo had wiki on, merge commit and rebase merge allowed, branch delete on merge off, vulnerability alerts off, and a `fixture` ruleset with the `non_fast_forward` rule.

### Case A: recover before the baseline PR merges

The run used `--check Tests`. It made the `baseline` ruleset 29310150 and opened PR #1. The diff after the run showed a change in each file of step 1:

- `repo.json`: auto-merge on, merge commit and rebase merge off, branch delete on merge on, wiki off, and the squash title and message set to `PR_TITLE` and `PR_BODY`.
- `actions-permissions.json`: `allowed_actions` changed from `all` to `selected`, and `sha_pinning_required` changed to `true`.
- The automated security fixes, the CodeQL default setup, private vulnerability reporting and the vulnerability alerts changed to on.
- `ruleset-29310150.json` was only in the `after` folder.

Secret scanning and push protection also changed to `enabled`. The recovery used steps 4 to 8. After it, only `pushed_at` and `updated_at` in `repo.json` differed.

### Case B: recover after the baseline PR merges

The run opened PR #2. The rehearsal merged it and ran the CLI again, which added the `Conventional Commits` check to ruleset 29310401. The revert PR #3 was blocked, because that check never reported:

```text
{"mergeStateStatus":"BLOCKED","mergeable":"MERGEABLE"}
X Pull request #3 is not mergeable: the base branch policy prohibits the merge.
```

PR #4 had a failing test and auto-merge on. The recovery deleted the ruleset 11 seconds before it turned off auto-merge for the repo, and GitHub merged PR #4 in that time:

```text
Tests                 fail  5s
{"merged":true,"merged_at":"2026-12-11T18:56:55Z","merged_by":"<account>","state":"closed"}
```

Because of this result, step 3 comes first. PR #3 merged after the ruleset change. Then the files and settings matched the saved state, except `pushed_at` and `updated_at`.

### Case C: restore a `baseline` ruleset that was there before the run

The rehearsal made a `baseline` ruleset 29311030 with an admin bypass, the include `refs/heads/release/*`, signed commits and 1 approval. The run used `--reset`:

```text
Removes from the baseline ruleset: rule required_signatures, pull_request.required_approving_review_count (1 -> 0), pull_request.dismiss_stale_reviews_on_push (true -> false), include refs/heads/release/*
```

The recovery used steps 4 to 8. After it, the ruleset had the same bypass actor, branch patterns and rules. Only the rule order and `updated_at` changed.

After the three cases, the repo had 10 CodeQL analyses. Two runs of the loop in step 10 deleted them, and the third run gave `no analysis found`.

### Step 3: stop auto-merge before the ruleset change

PR #7 had a failing test and auto-merge on, under a ruleset that required `Tests`. Step 3 turned off auto-merge, then the rehearsal deleted the ruleset. PR #7 stayed open:

```text
{"auto":false,"number":7}
{"auto_merge":null,"merged":false,"state":"open"}
```

</details>
