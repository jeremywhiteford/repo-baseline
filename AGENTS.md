# Agents guide

This guide is for agents that change the repo-baseline CLI. The command does not add this file to a target repo. [CONTRIBUTING.md](CONTRIBUTING.md) gives the full contributor steps.

## Commands

Run the tests. The tests use a fake `gh` and make no calls to GitHub.

```sh
node --test 'test/*.test.mjs'
```

Run a dry run on a repo that you own. A dry run reads the repo and changes nothing.

```sh
node bin/repo-baseline.mjs owner/repo --dry-run
```

## The live apply boundary

A run without `--dry-run` changes the target repo. It changes the repo settings and the `baseline` ruleset, and it opens a PR. Do not run it without the permission of the repo owner. Do not run it on a repo that you do not own.

In `run()` in [src/run.mjs](src/run.mjs), the line `if (options.dryRun) return` is the boundary. The code before it only reads. The code after it writes.

## Code map

| Part | Location |
|---|---|
| Entry point | [bin/repo-baseline.mjs](bin/repo-baseline.mjs) calls `run()` in [src/run.mjs](src/run.mjs) |
| Arguments | `parseArgs()` in [src/args.mjs](src/args.mjs) |
| Planner | `plan()` in [src/run.mjs](src/run.mjs) reads the repo and makes the list of requests |
| GitHub reads | `read()` and `repoState()` in [src/requests.mjs](src/requests.mjs) |
| Workflow scan | `scanWorkflows()` in [src/workflows.mjs](src/workflows.mjs) reads the workflows and each local action that they call |
| Installed rulesets | `readRulesets()`, `keptRules()` and `readClassicProtection()` in [src/rulesets.mjs](src/rulesets.mjs) |
| Baseline PR | `existingPullRequest()` in [src/pulls.mjs](src/pulls.mjs) finds an open baseline PR |
| Plan report | `readStates()` and `reportPlan()` in [src/report.mjs](src/report.mjs) |
| Writes | `openPullRequest()` in [src/pulls.mjs](src/pulls.mjs) and `applyRequests()` in [src/requests.mjs](src/requests.mjs) |
| Ruleset builder | `rulesetBody()` in [src/settings.mjs](src/settings.mjs) |
| Repo settings | `settingsRequests()` in [src/settings.mjs](src/settings.mjs) |
| Template manifest | `TEMPLATE_PATHS` in [src/template.mjs](src/template.mjs) lists each file that goes to a target repo |

## Guarantees

Each guarantee below links to the test that proves it.

- A dry run sends no write. Test: [a dry run reads the repo but changes nothing](test/run.test.mjs)
- The command adds only the template files that the target repo does not have. Test: [keeps only the template files that the target repo does not have](test/template.test.mjs)
- The command opens no PR when the target repo has each template file. Test: [opens no PR when the repo already has every template file](test/run.test.mjs)
- A real run sends only the writes that the plan shows as a change. Test: [sends only the writes that the plan shows as a change on a real run](test/run.test.mjs)
- A rerun keeps the approvals of the installed ruleset. Test: [a bare rerun keeps the approvals of the installed ruleset](test/run.test.mjs)
- A rerun keeps the signed commits rule and the other protections of the installed ruleset. Test: [a bare rerun keeps the approvals, checks and signed commits of the installed ruleset together](test/run.test.mjs)
- A rerun keeps the include and exclude branch patterns of the installed ruleset. Test: [a bare rerun keeps the default branch and release branch patterns of the installed ruleset](test/run.test.mjs)
- A rerun keeps the up-to-date setting of the required checks of the installed ruleset. Test: [a bare rerun keeps the up-to-date setting that the owner turned off](test/run.test.mjs)
- A rerun keeps the merge limit, timeout and build limit of the installed merge queue. Test: [a rerun preserves custom merge queue parameters](test/run.test.mjs)
- A rerun keeps the bypass actors of the installed ruleset. Test: [a rerun keeps the bypass actors of the installed ruleset](test/run.test.mjs)
- A rerun keeps the enforcement of the installed ruleset. Test: [a rerun keeps the installed enforcement evaluate or disabled](test/run.test.mjs)
- A rerun on a ruleset with bypass actors and no other change shows `no change` for the ruleset. Test: [a dry run shows no change on the ruleset when the installed ruleset has bypass actors and evaluate enforcement](test/run.test.mjs)
- A dry run shows the bypass actors and the enforcement that a rerun keeps. Test: [a dry run shows the bypass actors and the enforcement that a rerun keeps](test/run.test.mjs)
- A run with `--reset` sends no bypass actor and the enforcement `active`. Test: [a rerun with the reset flag sends no bypass actor and active enforcement](test/run.test.mjs)
- A dry run with `--reset` names each bypass actor that the ruleset write removes. Test: [a dry run with the reset flag names each bypass actor that the ruleset write removes](test/run.test.mjs)
- A dry run with `--reset` names the enforcement change. Test: [a dry run with the reset flag names the enforcement that the ruleset write changes](test/run.test.mjs)
- A first run sends no bypass actor and the enforcement `active`. Test: [a first run sends no bypass actor and active enforcement](test/run.test.mjs)
- A dry run and a real run send the same ruleset request when the installed ruleset has bypass actors. Test: [a dry run and a real run send the same ruleset request when the installed ruleset has bypass actors](test/run.test.mjs)
- The push warning names the bypass actors that the ruleset keeps. Test: [the push warning names the bypass actors when the installed ruleset keeps them](test/run.test.mjs)
- The command gives no push warning when the installed ruleset does not enforce its rules. Test: [gives no push warning when the installed ruleset does not enforce its rules](test/run.test.mjs)
- A dry run names each merge queue parameter that a ruleset write changes. Test: [a dry run with the reset and merge queue options names each merge queue parameter that changes](test/run.test.mjs)
- A dry run names each protection that a ruleset write removes. Test: [a dry run with the reset flag names each protection that the ruleset write removes](test/run.test.mjs)
- A failed request names the steps that succeeded and the steps that remain. Test: [names the steps that succeeded and the steps that remain when a request fails](test/run.test.mjs)
- A retry after a failed ruleset request opens no second PR. Test: [a retry after a failed ruleset request opens no second baseline PR and turns on auto-merge](test/run.test.mjs)
- The command uses an open PR from the `repo-baseline` branch only when the PR has the baseline title and targets the default branch. Test: [does not treat an open PR from the branch to another base as the baseline PR](test/run.test.mjs)
- The command never tells the user to delete the `repo-baseline` branch. Test: [does not tell the user to delete an unrelated branch with the baseline name](test/run.test.mjs)
- When a workflow on the default branch has its own `Conventional Commits` job that runs on pull requests, the baseline PR does not add the title workflow. Test: [leaves the title workflow out of the baseline PR when a workflow the repo wrote has a Conventional Commits job](test/run.test.mjs)
- The push warning does not name a workflow that pushes only to a branch other than the default branch. Test: [does not name a workflow that pushes only to a branch other than the default branch](test/run.test.mjs)
- The command turns on auto-merge only when the `baseline` ruleset or classic branch protection requires a check. Test: [turns on auto-merge when classic branch protection requires a check](test/run.test.mjs)
- The command counts the checks that classic branch protection requires, but it does not write classic branch protection. Test: [does not write classic branch protection or copy its checks into the ruleset](test/run.test.mjs)
- When the repo already allows auto-merge and no check is required, the baseline PR does not add the Dependabot auto-merge workflow. Test: [leaves the auto-merge workflow out of the baseline PR when the repo already allows auto-merge and no check is required](test/run.test.mjs)
- A run with `--keep` does not send the kept repo setting. Test: [applies the other repo settings and leaves out the kept setting](test/run.test.mjs)
- When the default branch has a Renovate config, the command does not turn on Dependabot security updates. Test: [does not turn on Dependabot security updates when the repo has a Renovate config file](test/run.test.mjs)
- A dry run and a real run on a repo that allows rebase merge and not squash merge stop before any write. Test: [a real run on a rebase-only repo stops before any write](test/run.test.mjs)
- A run with `--keep allow_squash_merge` alone on such a repo also stops. Test: [a rebase-only repo with only squash merge kept still stops before any write](test/run.test.mjs)
- A run with both merge settings kept sends no merge setting, and the ruleset allows only rebase merge. Test: [a rebase-only repo with both merge settings kept gets a rebase-only ruleset and no merge setting change](test/run.test.mjs)
- With `--keep allow_rebase_merge`, the ruleset allows the merge methods that the repo allows after the run. Test: [a rebase-only repo with only rebase merge kept gets squash merge and a squash and rebase ruleset](test/run.test.mjs)
- The command never sends an empty list of merge methods. Test: [stops before any write when the kept settings leave no merge method](test/run.test.mjs)
- The merge queue uses a merge method that the ruleset allows. Test: [a rebase-only repo with both merge settings kept names the installed squash queue method that it changes](test/run.test.mjs)
- When the ruleset allows only rebase merge, the auto-merge workflow and CONTRIBUTING.md describe rebase merge. Test: [a rebase-only repo with both merge settings kept gets an auto-merge workflow that rebases](test/run.test.mjs)
- A rerun with the same kept merge settings shows no change. Test: [a rerun with both merge settings kept shows no change on each request](test/run.test.mjs)
- A compare run sends no write. Test: [a compare run sends no write](test/compare.test.mjs)
- A compare run does not call a different file outdated. Test: [a compare run does not call a different file outdated](test/compare.test.mjs)
- The command does not add this guide to a target repo. Test: [the command does not add the agents guide to a target repo](test/agents.test.mjs)

These claims have no test:

- The fake `gh` routes match the real GitHub API responses. Nobody compares them with real calls.

## Review questions

Ask these questions about each change:

1. Does the change add an API write, or change the body of an API write? Does a dry run show that write?
2. Does a real run skip the write when the plan shows `no change`?
3. Does a rerun keep the values that a user set in an earlier run?
4. If the run stops after this write, does the error name the steps that remain?
5. Does a second run after a stopped run finish the work with no duplicate PR or ruleset?
6. Does the change add a file to `TEMPLATE_PATHS`? Each template file must pass `npx prettier --no-config --check`.
