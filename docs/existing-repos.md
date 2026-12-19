# Existing repos and monorepos

A run can change how the CI, release bots, and contributors of a repo work. Do a dry run first, and save the repo state with the steps in [RECOVERY.md](../RECOVERY.md). A real run shows the plan again and asks before the first write. In a script or a CI job, give `--yes`, because the run cannot ask with no terminal.

## Risks

| Risk | Severity |
|---|---|
| The workflow token becomes read-only. A workflow with no `permissions:` block fails when it pushes, comments, publishes, or reads PRs through the API. | high |
| A new ruleset has no bypass. A release script that pushes to the default branch fails. | high |
| Merge commits and rebase merges are turned off. | medium |
| The wiki and Projects are turned off. | medium |
| Dependabot security updates open one PR for each known vulnerability. A test monorepo got 7 PRs in 3 minutes. | medium |
| With `--strict-checks`, the up-to-date rule makes each PR update its branch after every merge. | low |
| The repo allows only actions that GitHub owns, each pinned to a full commit SHA. A workflow that you add later with another action does not start. Give `--keep actions` to skip the lock. See [Allow another action](what-it-changes.md#allow-another-action). | medium |
| Classic branch protection and other rulesets stay, and apply together with the ruleset. The plan names each other ruleset on the default branch. It names the classic branch protection only when that protection requires a check. | low |

## Workflows that push

The plan names each workflow with no `permissions:` block, and each workflow that looks like it pushes to the default branch.

<details>
<summary>How the plan finds a workflow that pushes</summary>

- A workflow looks like it pushes when it contains `git push`, `changesets/action`, or `semantic-release`.
- A `git push` counts when it names no branch, `HEAD`, or a branch from a `${{ }}` expression.
- A `git push` does not count when it pushes only tags (`--tags` or a `refs/tags/` refspec), or only other branches, such as `git push origin gh-pages`.
- The warning names the bypass actors of the ruleset, because their pushes do not fail.
- The plan gives no warning when the repo has no ruleset, or when the enforcement is not `active`.

</details>

## Run it again

The command is safe to run again. It updates the `baseline` ruleset in place, adds only the missing files, and skips each request that shows `no change`. When no request changes, the run does not ask, and says that the repo already matches the baseline.

A rerun keeps these values of the `baseline` ruleset:

- The approvals, the required checks, and the merge queue with its parameters, also on a private organization repo.
- Each rule that the command does not make, such as signed commits.
- Each review setting that is on, such as code owner review.
- The up-to-date setting of the required checks, also when it is off.
- The include and exclude branch patterns, such as `refs/heads/release/*`.
- The bypass actors and the enforcement, such as `evaluate`.
- The review thread resolution setting (`required_review_thread_resolution`) and the enforcement on create setting (`do_not_enforce_on_create`), also when the owner changed them.

An option changes only its own setting. The plan shows the kept values, for example `Kept from the baseline ruleset: enforcement active, bypass actors Team 5 (always)`. The plan also names each rule, check, or approval that the write adds, for example `Adds to the baseline ruleset: check Tests from GitHub Actions (app 15368)`.

The command stops before any write when the branch patterns of the installed ruleset do not cover the default branch. To fix it, change the branch patterns of the ruleset on GitHub, or run again with `--reset`.

If the baseline PR is still open, the command opens no second PR. A run can stop after it makes the `repo-baseline` branch and before it opens the PR. The next run then opens the PR from that branch. The branch must hold only the baseline commit, and that commit must add only the planned files.

## Remove protections

Give `--reset` to make the `baseline` ruleset from the options of this run only. It removes each value in [Run it again](#run-it-again) that you do not give again. The enforcement becomes `active`. The `Conventional Commits` check stays when its workflow is on the default branch.

This command keeps one approval and the `Tests` check, and removes all other checks and the merge queue:

```sh
npx github:jeremywhiteford/repo-baseline#v1.1.0 owner/repo --reset --approvals 1 --check Tests
```

A dry run names each value that the write removes or changes:

```text
Removes from the baseline ruleset: rule required_signatures, check Conventional Commits from app 9876, include refs/heads/release/*, bypass actor Team 5 (always)
Changes the baseline ruleset: enforcement (evaluate -> active)
```

## Compare the template files

Give `--compare` to see which files are different from the current templates:

```sh
npx github:jeremywhiteford/repo-baseline#v1.1.0 owner/repo --compare
```

The report puts each template file in one of three groups:

```text
Same as the template: .github/dependabot.yml
Missing: SECURITY.md
Different from the template: CONTRIBUTING.md
A different file can hold a change that the repo made on purpose. Compare each different file with the template before you change it.
```

- The command compares the exact text, so a reformatted file is different.
- The command compares each file with the version that a run adds to this repo, such as no `SECURITY.md` on a private repo.
- When the repo has its own `Conventional Commits` job, the report leaves out the title workflow. It also leaves out the title script when the `CONTRIBUTING.md` of the repo does not name the script.
- `--compare` with an option that changes the repo stops with an error.
