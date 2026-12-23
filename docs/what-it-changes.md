# What it changes

The command adds files and changes the repo settings on GitHub. A real run shows the plan, then asks before it applies the changes. `--yes` skips the question. A diagram in the contributor guide shows [how a run previews and applies these changes](../CONTRIBUTING.md#how-a-run-works).

## Files

The command adds each file below that the repo does not have, in one PR. It never changes a file that is already there. A file at another path that GitHub reads also counts. For example, `.github/CONTRIBUTING.md`, `docs/SECURITY.md`, `PULL_REQUEST_TEMPLATE.md` and `.github/dependabot.yaml` count.

| File | Purpose |
|---|---|
| `.github/workflows/conventional-commits.yml` | Checks that each PR title follows [Conventional Commits](https://www.conventionalcommits.org/) |
| `.github/scripts/check-conventional-title.mjs` | The title check, with no dependencies |
| `.github/dependabot.yml` | Opens one weekly PR for the minor and patch updates of the pinned actions, and one PR for each major update. A new release waits 7 days before Dependabot proposes it. |
| `.github/workflows/dependabot-auto-merge.yml` | Turns on auto-merge only for the weekly PR with the minor and patch updates. A person must merge each major update PR and each other Dependabot PR. |
| `.github/pull_request_template.md` | Gives each new PR a body outline with the headings `What changes`, `Why`, `How to test` and `Issue` |
| `CONTRIBUTING.md` | Tells contributors about the title format and the merge rules |
| `SECURITY.md` | Tells a reporter how to send a private vulnerability report. Only a public repo gets this file. |

If the repo already has a `Conventional Commits` job that runs on pull requests, the baseline PR leaves out the title workflow. The ruleset then requires the `Conventional Commits` check from the job of the repo. The PR also leaves out `.github/scripts/check-conventional-title.mjs` when the repo has its own `CONTRIBUTING.md` that does not name the script.

## Ruleset

The command adds a ruleset named `baseline` on the default branch. A new ruleset has no bypass, so it applies to admins too.

- Changes need a PR. By default the PR needs no approvals.
- With `--approvals` of 1 or more, a new push dismisses the old approvals. A person other than the author of the last push must approve the PR. A rerun keeps the installed values of these two settings. Give `--reset` to set them again.
- Review thread resolution is on, so a PR merges only after a person resolves each review thread.
- Squash merge is the only merge method, and history stays linear. A repo that allows only rebase merge can keep it. See [Keep rebase merge](#keep-rebase-merge).
- Force pushes and branch deletion are blocked.
- A PR branch does not need to be up to date with the default branch. Give `--strict-checks` to require it. A merge queue replaces this rule.
- Each `--check` and `--app-check` adds one required check.
- The plan shows the app that must report each required check. An installed check with no app shows as `from any app`, and a rerun keeps it that way.
- The `Conventional Commits` check is required after its workflow is on the default branch, so the run after the baseline PR merges requires it.
- If GitHub Actions is off on the repo, the workflows do not run. The command then does not require the `Conventional Commits` check, and the plan gives a warning.

## Repo settings

- Squash merge only, with the PR title and body as the commit message. To keep rebase merge, see [Keep rebase merge](#keep-rebase-merge).
- GitHub deletes the PR branch after the merge.
- Wiki and Projects are off.
- Dependabot alerts and Dependabot security updates are on.
- The workflow token is read-only and cannot approve PRs.
- On a public repo, the command turns on secret scanning, push protection, private vulnerability reporting, and code scanning default setup with CodeQL.

<details>
<summary>Auto-merge and Renovate rules</summary>

Auto-merge:

- The command turns on auto-merge only when the `baseline` ruleset or classic branch protection requires at least one check.
- A fresh repo gets auto-merge on the second run, when the ruleset requires the `Conventional Commits` check.
- If the repo already allows auto-merge and no check is required, the baseline PR leaves out the Dependabot auto-merge workflow. A later run with a required check adds it in a new PR.
- On a repo that cannot have a ruleset, such as a private repo on the Free plan, the command does not change the auto-merge setting.

Renovate:

- If the default branch has a Renovate config, the command does not turn on Dependabot security updates. Dependabot alerts stay on.
- The command looks for `renovate.json`, `renovate.json5`, `.renovaterc`, `.renovaterc.json` and `.renovaterc.json5` at the top level.
- It also looks for `renovate.json` and `renovate.json5` in `.github/` and `.gitlab/`, and for a `renovate` key in `package.json`.

</details>

## Actions permissions

The repo allows only actions that GitHub owns, and each action must be pinned to a full commit SHA.

- The command first reads the workflows on the default branch and each local action that they call.
- If an action breaks these rules, the command does not change the actions permissions. It names each action that you must pin or replace.
- If the command cannot parse a workflow or an action file, it names the file and does not change the actions permissions.
- The command reads YAML anchors and aliases, but it does not accept YAML tags.
- With `--keep actions`, the command does not send the two action lock writes. It still sets the workflow token to read-only.
- If GitHub Actions is off, the command does not send the two action lock writes, because the first write turns Actions on.

### Allow another action

After the lock, a workflow that uses another action does not start. An example is `actions/checkout@v4`, which is not pinned to a full commit SHA. To allow the action, do one of these steps:

- Pin the action to a full commit SHA, if GitHub owns it. For example, use `actions/checkout@<full commit SHA>` with the tag in a comment.
- In the repo on GitHub, open **Settings**, then **Actions**, then **General**. Under **Actions permissions**, allow the action, or allow all actions.
- Allow all actions with the API. This command removes the lock:

  ```sh
  gh api --method PUT repos/owner/repo/actions/permissions -F enabled=true -f allowed_actions=all
  ```

- On a new repo, give `--keep actions` on each run. The command then does not send the lock. `--keep actions` does not remove a lock that an earlier run sent.

[ADR 10](adr/0010-action-lock-default-and-keep-actions.md) gives the reason for the default.

## Public and private repos

The command reads the visibility of the repo from GitHub. On a private repo, some features cost money:

| Feature | On a private repo |
|---|---|
| Rulesets | Need GitHub Pro, Team, or Enterprise. On a free plan, the repo gets no ruleset and no Dependabot auto-merge workflow. The command also removes the `## Branch rules` section from the CONTRIBUTING.md that it adds. |
| Secret scanning and push protection | Need a GitHub Secret Protection licence. The command skips them. |
| Code scanning with CodeQL | Needs a GitHub Code Security licence. The command skips it. |
| Private vulnerability reporting | Works only on a public repo. The command skips it and adds no `SECURITY.md`. |
| Workflow runs | Use Actions minutes from the plan of the owner. |

After you upgrade the plan or make the repo public, run the command again.

## Merge queue

Give `--merge-queue` to add a merge queue to the `baseline` ruleset. The queue squash merges each PR and replaces the up-to-date rule.

- A new merge queue needs a public repo that an organization owns. On each other repo, the command logs the reason, and the ruleset has no merge queue.
- A rerun keeps an installed queue on each repo that an organization owns, also on a private repo.
- The queue runs the required checks again on a merge group. Each workflow that you name with `--check` needs the `merge_group` trigger. Without it, the check never reports, and the queue removes the PR.
- The `Conventional Commits` workflow has the trigger. It skips the title check on a merge group, and GitHub counts a skipped check as a pass.
- The plan names each GitHub Actions check with no job in a workflow with the trigger. It can also name a matrix job or a reusable workflow job.

A new queue gets the GitHub defaults: a check timeout of 60 minutes, a build limit of 5 merge groups, groups of 1 to 5 PRs, and a wait of 5 minutes for a full group.

A rerun keeps the queue parameters. The queue keeps its merge method when the ruleset allows it. Otherwise the command sets `SQUASH`, or `REBASE` when the ruleset does not allow squash merge. With `--reset --merge-queue`, the queue gets the defaults again, and the plan names each change:

```text
Changes the merge queue: merge_queue.max_entries_to_merge (2 -> 5)
```

## Keep a repo setting

Give `--keep <setting>` to leave a repo setting as it is. The command does not send that setting, and applies the other defaults. You can keep `allow_rebase_merge`, `allow_squash_merge`, `has_projects`, and `has_wiki`. Merge commits stay off, because the ruleset keeps history linear. You can also keep `actions`, which skips the action lock. See [Allow another action](#allow-another-action).

```sh
npx github:jeremywhiteford/repo-baseline#v1.1.1 owner/repo --keep has_projects
```

The plan shows each kept setting, for example `Kept by --keep: has_projects (true)` or `Kept by --keep: actions (the Actions permissions, with no action lock)`. The command does not store the kept settings, so give the same `--keep` on each run.

## Keep rebase merge

On a repo that allows rebase merge and not squash merge, a dry run and a real run stop before any change. To stay rebase-only, the error tells you to give `--keep allow_rebase_merge --keep allow_squash_merge`. It also says that `--keep allow_rebase_merge` alone turns on squash merge.

With a kept merge setting, the ruleset allows the merge methods that the repo allows after the run:

| Options | Repo after the run | Ruleset merge methods |
|---|---|---|
| `--keep allow_rebase_merge` | Squash merge and rebase merge | `squash`, `rebase` |
| `--keep allow_rebase_merge --keep allow_squash_merge` | Rebase merge only | `rebase` |
| `--keep allow_squash_merge` | The command stops, because the run turns off rebase merge | none |

The command stops when the kept settings leave no merge method. When the ruleset allows only rebase merge:

- The Dependabot auto-merge workflow runs `gh pr merge --auto --rebase`.
- CONTRIBUTING.md tells contributors to give each commit a Conventional Commits title, because each commit goes on the default branch.
- A compare run uses the same text.
