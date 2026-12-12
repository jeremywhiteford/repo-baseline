# repo-baseline

[![Tests workflow status on main](https://github.com/jeremywhiteford/repo-baseline/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/jeremywhiteford/repo-baseline/actions/workflows/tests.yml?query=branch%3Amain) [![Latest published release](https://img.shields.io/github/v/release/jeremywhiteford/repo-baseline)](https://github.com/jeremywhiteford/repo-baseline/releases/latest) [![MIT license](https://img.shields.io/github/license/jeremywhiteford/repo-baseline)](LICENSE)

One command gives a GitHub repo a standard set of rules, settings, and CI checks. Use it on a new repo or on a repo that you already have.

It is for a solo developer, a small agency, or a team admin who starts new repos often and wants the same setup on each repo.

A run changes three things on GitHub:

- **Merge rules.** Each change to the default branch must go through a pull request (PR). Force pushes and branch deletion are blocked. A PR can also need approvals or checks that pass.
- **Settings.** The command turns on squash merge, Dependabot, and the security features of your GitHub plan. It also limits which actions GitHub Actions can run. [What it changes](#what-it-changes) gives each setting.
- **Files.** The command opens the baseline PR with the missing workflow and contributor files. It never changes a file that the repo already has.

The rules and the settings change during the run. The files get to the default branch only when you merge the baseline PR. A preview (`--dry-run`) shows each change and changes nothing. A comparison (`--compare`) shows which files are different from the current templates.

The command adds no tests for your app. To require your tests on each PR, give the check name from the CI workflow of your repo to `--check`.

Go to the steps for your task:

- [Start a new repo](#quickstart-for-a-new-repo)
- [Preview the changes to an existing repo](#quickstart-for-an-existing-repo)
- [Check the tested repo types and known gaps](COMPATIBILITY.md)
- [Read the engineering decisions](#engineering-decisions)
- [Contribute to the CLI](CONTRIBUTING.md)

The command needs Node 22 or later and the [GitHub CLI](https://cli.github.com/), logged in with admin access to the repo. The `gh` token needs the `workflow` scope to add the workflow files. Run `gh auth refresh -s workflow` to add it.

## Trust and verification

The command needs admin access because it changes the repo on GitHub. A dry run reads the repo settings, the rulesets, the files, and the workflows on the default branch. It sends no write.

To check a release before you run it, follow [Verify the release before you run it](#verify-the-release-before-you-run-it).

To check the command yourself, read and run [the tests](#run-the-tests). The tests use a fake `gh` and make no calls to GitHub. The [releases page](https://github.com/jeremywhiteford/repo-baseline/releases) gives the commit of each release. [COMPATIBILITY.md](COMPATIBILITY.md) lists the repo types that the command ran on, and the known gaps. To report a security problem in private, follow the steps in [SECURITY.md](SECURITY.md).

## Quickstart for a new repo

These steps start from a new public repo with a README and no workflows. For a private repo, read [Public and private repos](#public-and-private-repos) first. [A real run](#a-real-run) shows each step on a public repo.

1. Create the repo with a README. The command needs one commit on the default branch.

   ```sh
   gh repo create owner/repo --public --add-readme
   ```

2. Do a dry run, and read the plan. The dry run changes nothing.

   ```sh
   npx github:jeremywhiteford/repo-baseline#v0.3.11 owner/repo --dry-run
   ```

3. Run the command. It opens the baseline PR and adds the `baseline` ruleset. The ruleset requires no check yet, so the baseline PR can merge.

   ```sh
   npx github:jeremywhiteford/repo-baseline#v0.3.11 owner/repo
   ```

4. Merge the baseline PR. The PR needs no approvals.

   ```sh
   gh pr merge repo-baseline --squash -R owner/repo
   ```

5. Run the same command again. The ruleset then requires the `Conventional Commits` check on each PR.

   ```sh
   npx github:jeremywhiteford/repo-baseline#v0.3.11 owner/repo
   ```

### Add a required check

Add a check only after you see it report on a PR. Add your CI workflow, open a PR, and let the workflow run. Copy the check name that GitHub shows on the PR. Then give the name to `--check`. This example requires a check named `Tests`:

```sh
npx github:jeremywhiteford/repo-baseline#v0.3.11 owner/repo --check Tests
```

A later run without `--check` keeps the check. A required check that never reports blocks every PR.

### Pin the version

The `#v0.3.11` tag pins the command to one release. A ruleset blocks each change to a release tag, so the tag always points to the same commit. The [releases page](https://github.com/jeremywhiteford/repo-baseline/releases) gives the version, the commit SHA, and the changes of each release. To run one commit, put its full SHA after the `#`. Add `--version` to the command to show the version that it runs.

### Verify the release before you run it

GitHub signs an attestation for each release when it publishes the release. The attestation names the tag and the commit of the tag. v0.3.3 is the first release with an attestation. The releases before v0.3.3 have no attestation, so `gh release verify` fails for them.

The steps below need GitHub CLI 2.83.0 or later. The quickstart commands work with an older `gh`. Before 2.83.0, `gh release verify` does not exist or does not find the attestations of this repo.

1. Show the installed version of `gh`. If it is older than 2.83.0, upgrade `gh` with the [install instructions](https://github.com/cli/cli#installation).

   ```sh
   gh --version
   ```

2. Verify the release. The command shows the commit of the tag and `Release v0.3.11 verified!`.

   ```sh
   gh release verify v0.3.11 -R jeremywhiteford/repo-baseline
   ```

3. Get the commit SHA from the attestation, then do a dry run of that commit. If the verification fails or gives no SHA, the `&&` stops the commands before `npx` starts. An older `gh` also fails here, so `npx` does not start.

   ```sh
   SHA=$(gh release verify v0.3.11 -R jeremywhiteford/repo-baseline --format json --jq '.verificationResult.statement.subject[] | select(.uri) | .digest.sha1') &&
     test ${#SHA} -eq 40 &&
     npx github:jeremywhiteford/repo-baseline#$SHA owner/repo --dry-run
   ```

The quickstart commands check no attestation. The attestation shows what GitHub published. It does not show who wrote the code of the release.

## Quickstart for an existing repo

Start with a dry run. It shows the plan and changes nothing in the repo.

Before the real run, save the settings and the rulesets of the repo, so that you can undo the run. [RECOVERY.md](RECOVERY.md) gives the steps to save and to restore them.

1. Run the command with `--dry-run`, and read the plan.

   ```sh
   npx github:jeremywhiteford/repo-baseline#v0.3.11 owner/repo --dry-run
   ```

   The plan below shows three types of line. The first two lines are an example. The third line comes from a real dry run.

   ```text
   Add in a PR: CONTRIBUTING.md
   PATCH repos/owner/repo: delete_branch_on_merge: false -> true
   Action permissions not changed because of: actions/checkout@v7 (not pinned to a full commit SHA), amannn/action-semantic-pull-request@v6 (not pinned to a full commit SHA, not owned by GitHub).
   ```

   - `Add in a PR` names each file that the command adds. The file goes into the baseline PR. The repo gets the file only when you merge the PR.
   - `PATCH repos/owner/repo` gives each repo setting that changes, with its old and new value. The command applies the setting during the run. The PR does not contain settings.
   - `not changed because of` names a change that the command skips. Here, two actions are not pinned to a full commit SHA, and GitHub does not own the second action. The actions permissions stay the same.

   The `baseline` ruleset also applies during the run. Read [Existing repos and monorepos](#existing-repos-and-monorepos) for the risks to CI and release workflows.

2. Fix each problem that the plan names. Then run the command without `--dry-run`. It applies the settings and the ruleset, and opens the baseline PR.

   ```sh
   npx github:jeremywhiteford/repo-baseline#v0.3.11 owner/repo
   ```

3. Merge the baseline PR.

   ```sh
   gh pr merge repo-baseline --squash -R owner/repo
   ```

4. Run the same command again. The ruleset then requires the `Conventional Commits` check on each PR. To require a check from your CI, read [Add a required check](#add-a-required-check).

## Engineering decisions

Each line gives a decision, its trade-off, and the evidence.

- **A dry run stops before the first write.** In `run()`, the line [`if (options.dryRun) return`](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.11/src/run.mjs#L176) is the boundary. The code before it only reads. Trade-off: a dry run reads the same state as a real run, so it also needs admin access. Evidence: [AGENTS.md](AGENTS.md#guarantees).
- **Plan, then apply.** The plan shows `no change` for each request that GitHub already matches. A real run sends only the other requests. Trade-off: if GitHub refuses to read a current value, the command sends the request. Evidence: [Run it again](#run-it-again).
- **A rerun keeps your settings.** A rerun keeps the approvals, checks, other rules, branch patterns, merge queue parameters, bypass actors, and enforcement of the `baseline` ruleset. Trade-off: to remove a check or a rule, you must give `--reset`. Evidence: [the v0.3.5 branch pattern run](COMPATIBILITY.md#results), [Remove protections](#remove-protections).
- **A ruleset, not classic branch protection.** [`rulesetBody()`](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.11/src/settings.mjs#L114) makes one ruleset named `baseline`. A new ruleset has no bypass. Each run updates it by name and keeps its bypass actors. Classic branch protection and other rulesets stay and apply together with it. Trade-off: a private repo on the Free plan gets no ruleset. Evidence: [Existing repos and monorepos](#existing-repos-and-monorepos), [Public and private repos](#public-and-private-repos).
- **Attested and immutable releases.** From v0.3.3, GitHub signs an attestation for each release. Nobody can move the tag or change the assets of a published release. Trade-off: the quickstart command checks no attestation, and the check needs GitHub CLI 2.83.0 or later. Evidence: [Verify the release](#verify-the-release-before-you-run-it), [RELEASING.md](RELEASING.md#immutable-releases-and-attestations).
- **Live runs on real repos.** COMPATIBILITY.md gives the release, the date, and the result of each live run, and names the options that no run tested. The [Integration workflow](https://github.com/jeremywhiteford/repo-baseline/actions/workflows/integration.yml) creates a new public repo for each scenario. Trade-off: the workflow starts only by hand, so a PR does not run it. Evidence: [COMPATIBILITY.md](COMPATIBILITY.md#results), [Integration run 48713570279](https://github.com/jeremywhiteford/repo-baseline/actions/runs/48713570279).
- **A fake `gh` in the unit tests.** The tests give `run()` a fake `gh` that answers from fixed routes, so they make no calls to GitHub. AGENTS.md links each guarantee to the test that proves it. Trade-off: no test compares the fake routes with the real GitHub API. The live runs cover that gap. Evidence: [AGENTS.md](AGENTS.md#guarantees), [Run the tests](#run-the-tests).

## A real run

On 2026-12-10, release [v0.3.6](https://github.com/jeremywhiteford/repo-baseline/releases/tag/v0.3.6) (commit `11bf8c6`) ran on the public repo [jeremywhiteford/repo-baseline-demo](https://github.com/jeremywhiteford/repo-baseline-demo). The repo had only a README before the run. Each step below follows the [Quickstart for a new repo](#quickstart-for-a-new-repo). The commands and the output below come from release v0.3.6. To run the current release, use the commands in the quickstart.

1. Create the repo.

   ```sh
   gh repo create jeremywhiteford/repo-baseline-demo --public --add-readme
   ```

2. Run a dry run. These lines come from the real plan:

   ```sh
   npx github:jeremywhiteford/repo-baseline#v0.3.6 jeremywhiteford/repo-baseline-demo --dry-run
   ```

   ```text
   Add in a PR: .github/workflows/conventional-commits.yml, .github/workflows/dependabot-auto-merge.yml, .github/scripts/check-conventional-title.mjs, .github/dependabot.yml, .github/pull_request_template.md, CONTRIBUTING.md, SECURITY.md
   PATCH repos/jeremywhiteford/repo-baseline-demo: allow_merge_commit: true -> false, allow_rebase_merge: true -> false, squash_merge_commit_title: COMMIT_OR_PR_TITLE -> PR_TITLE, squash_merge_commit_message: COMMIT_MESSAGES -> PR_BODY, delete_branch_on_merge: false -> true, has_wiki: true -> false, has_projects: true -> false
   PUT repos/jeremywhiteford/repo-baseline-demo/automated-security-fixes: enabled: false -> true
   PUT repos/jeremywhiteford/repo-baseline-demo/actions/permissions {"enabled":true,"allowed_actions":"selected","sha_pinning_required":true}
   PATCH repos/jeremywhiteford/repo-baseline-demo/code-scanning/default-setup {"state":"configured"}
   The Conventional Commits check is not required yet. Merge the baseline PR, then run again.
   ```

3. Run the command without `--dry-run`. The run applies the settings, the actions permissions, the security features, and the `baseline` ruleset to the repo at once. It puts the 7 files in [PR #1](https://github.com/jeremywhiteford/repo-baseline-demo/pull/1). The repo gets the files only after the PR merges.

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

   This part of the response shows the required check after the second run:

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

After the run, the repo README came in through [PR #2](https://github.com/jeremywhiteford/repo-baseline-demo/pull/2). That PR merged only after the required `Conventional Commits` check passed.

## What it changes

A starter template gives a new repo its files, but it does not change the settings of the repo on GitHub. This command does both.

A diagram in the contributor guide shows [how a run previews and applies these changes](CONTRIBUTING.md#how-a-run-works).

**Files, in one pull request.** The command adds each file below that the repo does not have. It never changes a file that is already there.

| File | Purpose |
|---|---|
| `.github/workflows/conventional-commits.yml` | Checks that each PR title follows [Conventional Commits](https://www.conventionalcommits.org/) |
| `.github/scripts/check-conventional-title.mjs` | The title check, with no dependencies |
| `.github/dependabot.yml` | Opens one weekly PR that updates every pinned action. A new release waits 7 days before Dependabot proposes it. |
| `.github/workflows/dependabot-auto-merge.yml` | Turns on auto-merge for each Dependabot PR that updates GitHub Actions. GitHub merges the PR after the required checks pass. A person must merge each other Dependabot PR, such as an npm or security update. |
| `.github/pull_request_template.md` | Gives each new PR a body outline and a line that closes an issue |
| `CONTRIBUTING.md` | Tells contributors about the title format and the merge rules |
| `SECURITY.md` | Tells a reporter how to send a private vulnerability report from the Security tab. Only a public repo gets this file, because private vulnerability reporting stays off on a private repo. |

**A ruleset named `baseline` on the default branch.** A new ruleset has no bypass, so it applies to admins too. A rerun keeps the bypass actors and the enforcement of the installed ruleset.

- Changes need a PR. By default the PR needs no approvals.
- All review conversations must be resolved before the merge.
- Squash merge is the only merge method, and history stays linear. With a kept merge setting, the ruleset allows the merge methods that the repo allows after the run.
- Force pushes and branch deletion are blocked.
- The Conventional Commits check must pass after its workflow is on the default branch. The first run opens the PR that adds the workflow. Merge that PR, then run the command again to require the check.
- If a workflow on the default branch already has a job named `Conventional Commits` that runs on pull requests, the baseline PR leaves out `.github/workflows/conventional-commits.yml`. The first run then requires the existing check.
- Each `--check` adds one more required check.
- The PR branch must be up to date with the default branch. A merge queue replaces this rule.

**Repo settings.**

- Squash merge only, with the PR title and body as the commit message. On a repo that allows rebase merge and not squash merge, the command stops first. See [Keep rebase merge](#keep-rebase-merge).
- GitHub deletes the PR branch after the merge.
- Auto-merge is available on a repo that gets a ruleset. The command turns on auto-merge only when the `baseline` ruleset or the classic branch protection of the default branch requires at least one check. On a fresh repo, the first run requires no check, so it leaves auto-merge as it is and the plan tells you to merge the baseline PR, then run again. The second run requires the Conventional Commits check and turns on auto-merge. If the repo already allows auto-merge and no check is required, the baseline PR leaves out `.github/workflows/dependabot-auto-merge.yml`, so that no Dependabot PR merges with no check. A later run with a required check adds the workflow in a new PR. On a repo with no ruleset, the command does not change the auto-merge setting, so auto-merge stays off by default. GitHub ignores that setting on a private repo of a free plan and gives no error.
- Wiki and Projects are off. Give `--keep` to keep either setting as it is, or to keep squash merge or rebase merge as it is.
- Dependabot alerts and Dependabot security updates are on. If the default branch has a Renovate config, the command does not turn on Dependabot security updates and gives the reason. Dependabot alerts stay on. The command looks for `renovate.json`, `renovate.json5`, `.renovaterc`, `.renovaterc.json` and `.renovaterc.json5`. It also looks for `renovate.json` and `renovate.json5` in `.github/` and `.gitlab/`, and for a top-level `renovate` key in `package.json`.
- The workflow token is read-only and cannot approve PRs.
- Secret scanning and push protection are on for a public repo. A private repo needs GitHub Secret Protection for these, so the command skips them.
- Private vulnerability reporting is on for a public repo. A researcher can then report a security problem without a public issue. The command skips it on a private repo.
- Code scanning default setup with CodeQL is on for a public repo. A private repo needs GitHub Code Security for this, so the command skips it and gives the reason.

**Actions permissions.** The repo allows only actions that GitHub owns, and each action must be pinned to a full commit SHA. The command reads the workflows on the default branch first, and each local action that they call. If a workflow uses an action that breaks these rules, the command does not change the actions permissions. It names each action that you must pin or replace. If the command cannot parse a workflow or an action file, it names the file and does not change the actions permissions. The command reads YAML anchors and aliases in these files, but it does not accept YAML tags.

## Options

| Option | Effect |
|---|---|
| `--check <name>` | Adds a required status check that GitHub Actions must report. Use the job name that GitHub shows on a PR. Repeat the option for each check. A second run adds the check to the checks that the `baseline` ruleset already requires. |
| `--app-check <app-id>:<name>` | Adds a required status check that the GitHub App with this ID must report. Use it for a check from an external CI service. The app ID is a positive whole number. Repeat the option for each check. To require one check name from two apps, give the name with each app. |
| `--approvals <n>` | Sets the number of approvals that a PR needs, from 0 to 10. The default is 0. A second run without the option keeps the number in the `baseline` ruleset. With no bypass actor, a value above 0 stops a solo owner from merging their own PRs. |
| `--merge-queue` | Adds a merge queue to the ruleset of a public organization repo. See [Merge queue](#merge-queue). |
| `--keep <setting>` | Leaves the repo setting as it is. Use `allow_rebase_merge`, `allow_squash_merge`, `has_projects`, or `has_wiki`. Repeat the option for each setting. Give the option on each run. See [Keep a repo setting](#keep-a-repo-setting). |
| `--reset` | Makes the `baseline` ruleset from the options of this run only. Without the option, a second run keeps the approvals, checks, merge queue, review settings, other rules, branch patterns, bypass actors, and enforcement of the ruleset. See [Remove protections](#remove-protections). |
| `--dry-run` | Shows the files, each repo setting that changes with its old and new value, and the body of each other API request. Shows `no change` for each request that matches the repo. Changes nothing. |
| `--compare` | Compares the template files in the repo with the current templates, and changes nothing. Takes no option that changes the repo. See [Compare the template files](#compare-the-template-files). |

Add a required check only after its workflow is on the default branch. A required check that never runs blocks every PR.

The plan shows the app that must report each required check. An installed check with no app shows as `from any app`, and a second run keeps it that way.

## Merge queue

Give `--merge-queue` to add a merge queue to the `baseline` ruleset. The queue squash merges each PR. It replaces the rule that a PR branch must be up to date.

A merge queue needs a public repo that an organization owns. On each other repo, the command applies the rest of the baseline and keeps the up-to-date rule. It logs a note that gives the reason.

The queue runs the required checks again on a merge group before the merge. Each workflow that you name with `--check` needs the `merge_group` trigger. Without the trigger, the check never reports, and the queue removes the PR. The Conventional Commits workflow has the trigger. It skips the title check on a merge group, because a merge group has no PR title. GitHub counts a skipped check as a pass.

The plan names each GitHub Actions check that has no job in a workflow with the `merge_group` trigger. These checks come from `--check` and from the `baseline` ruleset. The plan does not name a check from another app, because no workflow reports it. The command compares the check name with the `name:` of each job. It uses the job key when a job has no name. A matrix job and a job in a reusable workflow report a longer check name. The plan can then name a check that runs.

The queue uses the GitHub defaults: a status check timeout of 60 minutes, a build limit of 5 merge groups, groups of 1 to 5 PRs, and a wait of 5 minutes for a full group. Each PR must pass its own checks.

A new queue gets these defaults. A second run keeps the queue parameters of the `baseline` ruleset, such as a merge limit of 2. The queue keeps its merge method when the `baseline` ruleset allows it. Otherwise the command sets `SQUASH`, or `REBASE` when the ruleset does not allow squash merge. The plan gives a note when the merge method changes. With `--reset --merge-queue`, the queue gets the defaults again. The plan names each parameter that changes, for example `Changes the merge queue: merge_queue.max_entries_to_merge (2 -> 5)`.

## Public and private repos

The command reads the visibility of the repo from GitHub, so you do not give a flag for it.

On a private repo, some features cost money:

- Rulesets need a paid plan for the owner: GitHub Pro, Team, or Enterprise. On a free plan, the command applies all the other settings and files, but the default branch gets no ruleset. It also leaves out Dependabot auto-merge, because no required check gates the merge. Run the command again after you upgrade the plan.
- Secret scanning and push protection need a paid GitHub Secret Protection licence. The command skips them on a private repo.
- Code scanning with CodeQL needs a paid GitHub Code Security licence. The command skips it on a private repo.
- Each workflow run uses Actions minutes from the plan of the owner.

Private vulnerability reporting works only on a public repo. On a private repo, the command does not turn it on, and it does not add `SECURITY.md`.

If you make a private repo public later, run the command again. It then turns on the features for a public repo.

## Existing repos and monorepos

Run the command with `--dry-run` first, and read the plan. A run on a repo that already has CI, release bots, or many contributors can change how they work.

| Risk | Severity |
|---|---|
| The workflow token becomes read-only. A workflow without its own `permissions:` block fails when a step pushes, comments, or publishes. A step that reads PRs or issues through the API also fails. | high |
| A new ruleset has no bypass. A release script that pushes to the default branch fails. | high |
| Merge commits and rebase merges are turned off. On a repo that allows rebase merge and not squash merge, the command stops before any change and names the change. | medium |
| The wiki and Projects are turned off. GitHub keeps the wiki content. Give `--keep` to keep either setting. | medium |
| Dependabot security updates open one PR for each known vulnerability at the same time. A test monorepo got 7 npm PRs in 3 minutes. A person must merge each PR that does not update a GitHub Action. A repo with a Renovate config does not get Dependabot security updates. | medium |
| The strict up-to-date rule makes each PR rebase after every merge. | low |
| Classic branch protection stays, and applies together with the ruleset. The plan names each check that classic branch protection requires. If GitHub refuses to show classic branch protection, the plan says so. | low |
| Other rulesets on the default branch stay, and apply together with the ruleset. The strictest rule wins. The plan names each active ruleset that targets the default branch. | low |

The plan names each workflow with no `permissions:` block. It also names each workflow that looks like it pushes to the default branch. A workflow looks like it pushes when it contains `git push`, `changesets/action`, or `semantic-release`. A `git push` that pushes only tags (`--tags`, or a `refs/tags/` refspec) does not count, because the ruleset applies only to the default branch. A `git push` that names only other branches, such as `git push origin gh-pages`, also does not count. A `git push` with no branch, to `HEAD`, or to a branch from a `${{ }}` expression counts. The plan gives the matched text next to each workflow. For `git push`, the matched text is the full command. On a repo with no ruleset, the plan does not name the workflows that push. When the installed `baseline` ruleset has bypass actors, the warning names them, because a push from a bypass actor does not fail. When its enforcement is not `active`, the plan does not name the workflows that push.

## Run it again

The command is safe to run more than one time. It updates the `baseline` ruleset in place and adds only the missing files. A second run keeps the approvals, the required checks, and the merge queue of the ruleset with its parameters. It keeps a check with the Conventional Commits name from an app other than GitHub Actions. It also keeps each rule that the command does not make, such as signed commits. It keeps each review setting that is on, such as code owner review. It keeps the up-to-date setting of the required checks, also when it is off. It keeps the include and exclude branch patterns of the ruleset, such as `refs/heads/release/*`. It keeps the bypass actors and the enforcement of the ruleset, such as `evaluate`. The plan shows them, for example `Kept from the baseline ruleset: enforcement active, bypass actors Team 5 (always)`. If the patterns do not cover the default branch, the command stops before it changes the repo. The error names the patterns and the reason. An option that you give changes only its own setting. The command adds the Conventional Commits check when its workflow is on the default branch. A real run sends only the requests that the plan does not show as `no change`. If GitHub refuses to read the current value, the command sends the request. If the baseline PR is still open, the command applies the settings and does not open a second PR. Run it after you add a workflow, to add the new required check.

## Remove protections

Give `--reset` to remove protections from the `baseline` ruleset. The command then makes the ruleset from the options of this run only. It removes each approval, check, and merge queue that you do not give again. It also removes each rule that the command does not make, such as signed commits, and turns off each review setting that the baseline does not turn on. It sets the branch patterns to the default branch only. It removes each bypass actor and sets the enforcement to `active`. It keeps the Conventional Commits check from GitHub Actions when its workflow is on the default branch.

For example, this command keeps one approval and the `Tests` check, and removes all other checks and the merge queue:

```sh
npx github:jeremywhiteford/repo-baseline#v0.3.11 owner/repo --reset --approvals 1 --check Tests
```

Run the command with `--dry-run` first to see the new ruleset. The plan names each rule, check, setting, branch pattern, and bypass actor that the ruleset write removes, for example `Removes from the baseline ruleset: rule required_signatures, check Conventional Commits from app 9876, include refs/heads/release/*, bypass actor Team 5 (always)`. It also names a change of the enforcement, for example `Changes the baseline ruleset: enforcement (evaluate -> active)`.

## Compare the template files

The command adds only the missing template files. It does not change a template file that the repo already has. A new release can change a template. Give `--compare` to see which files in the repo are different from the current templates:

```sh
npx github:jeremywhiteford/repo-baseline#v0.3.11 owner/repo --compare
```

The command reads the repo, sends no write, and puts each template file in one of three groups:

```text
Same as the template: .github/dependabot.yml
Missing: SECURITY.md
Different from the template: CONTRIBUTING.md
A different file can hold a change that the repo made on purpose. Compare each different file with the template before you change it.
```

A file can be different because it comes from an earlier release, or because the repo changed it on purpose. The command cannot tell the two apart. It compares the exact text, so a file that the formatter of the repo changed is also different. The command compares each file with the version that a run adds to this repo. A private repo gets no `SECURITY.md`, and a repo with no ruleset gets no auto-merge workflow and no branch rules in `CONTRIBUTING.md`.

When a workflow already has a `Conventional Commits` job that runs on pull requests, the report leaves out `.github/workflows/conventional-commits.yml` and names that workflow.

`--compare` with `--dry-run` gives the same report. The command stops with an error when `--compare` comes with `--check`, `--app-check`, `--approvals`, `--merge-queue`, `--keep`, or `--reset`.

## Keep a repo setting

Give `--keep <setting>` to leave a repo setting under your control. The command does not send that setting, and applies the other defaults. You can keep `allow_rebase_merge`, `allow_squash_merge`, `has_projects`, and `has_wiki`. Repeat the option for each setting. Merge commits stay off, because the ruleset keeps history linear.

For example, this command keeps GitHub Projects on and applies the other defaults:

```sh
npx github:jeremywhiteford/repo-baseline#v0.3.11 owner/repo --keep has_projects
```

The plan shows each kept setting with its current value, for example `Kept by --keep: has_projects (true)`. The command does not store the kept settings. Give the same `--keep` on each run. A run without `--keep has_projects` turns Projects off. The `--reset` option changes only the ruleset, and does not change a kept setting.

### Keep rebase merge

A repo that allows rebase merge and not squash merge puts each branch commit on the default branch. On such a repo, a dry run and a real run stop before any change. The error names the merge setting changes and tells you to give `--keep allow_rebase_merge`. The command exits with an error code. A repo that already allows squash merge gets squash merge only, as before.

With a kept merge setting, the command does not send that setting. The merge methods of the `baseline` ruleset follow the merge methods that the repo allows after the run:

| Options | Repo after the run | Ruleset merge methods |
|---|---|---|
| `--keep allow_rebase_merge` | Squash merge and rebase merge | `squash`, `rebase` |
| `--keep allow_rebase_merge --keep allow_squash_merge` | Rebase merge only | `rebase` |
| `--keep allow_squash_merge` | The command stops, because the run turns off rebase merge | none |

The plan shows the kept merge settings and the merge methods of the ruleset, for example `Merge methods of the baseline ruleset: rebase. They follow the merge settings that --keep keeps.` The command stops when the kept settings leave no merge method. A merge queue uses a merge method that the ruleset allows, as [Merge queue](#merge-queue) explains.

When the ruleset allows only rebase merge, the baseline PR describes rebase merge. The Dependabot auto-merge workflow runs `gh pr merge --auto --rebase`. CONTRIBUTING.md tells contributors to give each commit a title in the Conventional Commits format, because each commit goes on the default branch. A compare run uses the same text when the repo allows rebase merge and not squash merge.

## What the title check trusts

The title workflow runs the title script from the base revision of the PR. A PR that changes `.github/scripts/check-conventional-title.mjs` cannot change the check of its own title. The new script applies only after the PR merges. The job has read-only access to the repo.

On the first PR that adds the workflow, the base revision has no script. The workflow then runs the script from the PR. The check is not required on this PR.

The workflow file comes from the PR. A PR that changes `.github/workflows/conventional-commits.yml` can skip the check or remove it. Review each change to `.github/workflows/` before you merge it.

## Why pin actions to a SHA

The owner of an action repo can move a tag such as `@v4` to different code. In March 2025, an attacker moved the tags of `tj-actions/changed-files`, and the changed action printed secrets into the build logs of many repos. Nobody can change the code that a commit SHA points to. Dependabot keeps the pinned SHAs up to date.

## Run the tests

```sh
node --test 'test/*.test.mjs'
```

## Licence

[MIT](LICENSE)
