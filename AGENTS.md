# Agents guide

This guide is for agents that change the repo-baseline CLI. The command does not add this guide to a target repo. [CONTRIBUTING.md](CONTRIBUTING.md) gives the full contributor steps.

## Commands

The tests use a fake `gh` and make no calls to GitHub. The suite takes about 140 s.

```sh
node --test 'test/*.test.mjs'
```

A dry run reads the repo and changes nothing. Use a repo that you own.

```sh
node bin/repo-baseline.mjs owner/repo --dry-run
```

## The live apply boundary

A run without `--dry-run` changes the repo settings and the `baseline` ruleset, and it opens a PR. Run it only on a repo that you own, with the permission of the owner.

In `run()` in [src/run.mjs](src/run.mjs), the line `if (options.dryRun) return` is the boundary. The code before it only reads. After the boundary, `confirm()` asks the user before the first write. The `--yes` option skips the question.

## Code map

| Part | Location |
|---|---|
| Entry point | [bin/repo-baseline.mjs](bin/repo-baseline.mjs) calls `run()` in [src/run.mjs](src/run.mjs) |
| Arguments | `parseArgs()` in [src/args.mjs](src/args.mjs) |
| Planner | `plan()` in [src/run.mjs](src/run.mjs) reads the repo and makes the list of requests |
| GitHub reads | `read()` and `repoState()` in [src/requests.mjs](src/requests.mjs). `lacksWorkflowScope()` in [src/pulls.mjs](src/pulls.mjs) reads the scopes of the `gh` token |
| Workflow scan | `scanWorkflows()` in [src/workflows.mjs](src/workflows.mjs) reads the workflows and each local action that they call |
| Installed rulesets | `readRulesets()`, `keptRules()` and `readClassicProtection()` in [src/rulesets.mjs](src/rulesets.mjs) |
| Baseline PR | `existingPullRequest()` in [src/pulls.mjs](src/pulls.mjs) finds an open baseline PR |
| Plan report | `readStates()` and `reportPlan()` in [src/report.mjs](src/report.mjs) |
| Writes | `pullRequestSteps()` in [src/pulls.mjs](src/pulls.mjs) gives the baseline PR writes. `applyRequests()` in [src/requests.mjs](src/requests.mjs) sends them, then the other requests |
| Ruleset builder | `rulesetBody()` in [src/settings.mjs](src/settings.mjs) |
| Repo settings | `settingsRequests()` in [src/settings.mjs](src/settings.mjs) |
| Template manifest | `TEMPLATE_PATHS` in [src/template.mjs](src/template.mjs) lists each file that goes to a target repo |
| Fake `gh` | [test/fake-gh.mjs](test/fake-gh.mjs) answers the GitHub requests of the unit tests |

## Guarantees

Each guarantee links to the test that proves it. "Installed" means the `baseline` ruleset that the repo has before the run.

### Writes

- A dry run sends no write. Test: [a dry run reads the repo but changes nothing](test/run.test.mjs)
- A dry run ends with a line that says that it made no change. Test: [a dry run ends with a line that says that it made no change](test/run.test.mjs)
- The command adds only the missing template files. Test: [keeps only the template files that the target repo does not have](test/template.test.mjs)
- A template file at another path that GitHub accepts counts as present. Test: [does not add a template file that the repo has at another path that GitHub accepts](test/run.test.mjs)
- No PR when the repo has each template file. Test: [opens no PR when the repo already has every template file](test/run.test.mjs)
- A real run asks before the first write. Test: [a real run asks to apply the number of changes to the repo](test/run.test.mjs)
- A real run sends the writes only after the answer `y` or `yes`, in any case. Test: [a real run sends the writes only when the answer is y or yes in any case](test/run.test.mjs)
- With `--yes`, a real run does not ask. Test: [a real run with --yes sends the writes and does not ask](test/run.test.mjs)
- With no terminal and no `--yes`, a real run stops before any write. Test: [a real run with no terminal and no --yes stops before any write and names --yes](test/run.test.mjs)
- A dry run and a compare run do not ask. Test: [a dry run does not ask](test/run.test.mjs)
- A real run with no change does not ask. Test: [a real run with no change does not ask and says that the repo matches the baseline](test/run.test.mjs)
- A real run sends only the writes that the plan shows as a change. Test: [sends only the writes that the plan shows as a change on a real run](test/run.test.mjs)
- A failed request names the steps that succeeded and the steps that remain. Test: [names the steps that succeeded and the steps that remain when a request fails](test/run.test.mjs)
- A retry after a failed ruleset request opens no second PR. Test: [a retry after a failed ruleset request opens no second baseline PR and turns on auto-merge](test/run.test.mjs)
- A compare run sends no write. Test: [a compare run sends no write](test/compare.test.mjs)
- A compare run does not call a different file outdated. Test: [a compare run does not call a different file outdated](test/compare.test.mjs)
- The ruleset write comes before the Actions and security writes. Auto-merge comes after the Actions writes. Test: [sends the baseline ruleset write before the Actions and security writes, and auto-merge after the Actions writes](test/run.test.mjs)
- A failed CodeQL write leaves the ruleset and auto-merge applied. Test: [a failed CodeQL write leaves the baseline ruleset and auto-merge applied](test/run.test.mjs)
- A run with `--keep actions` sends neither action lock write. Test: [a run with --keep actions sends neither action lock write](test/run.test.mjs)
- A run with `--keep actions` still sends the workflow token permissions write. Test: [a run with --keep actions still sends the workflow token permissions write](test/run.test.mjs)
- A dry run with `--keep actions` names the kept setting. Test: [a dry run with --keep actions names the kept Actions permissions](test/run.test.mjs)
- An HTTP 409 on an action lock write does not stop the run. Test: [finishes the run when GitHub answers 409 to the Actions permissions write](test/run.test.mjs)
- The command reads the HTTP status from the response, also when the gh error text has no status. Test: [gives a 409 with the errors as a string as a failed result when stderr has no HTTP status](test/gh.test.mjs)
- After that 409, the command skips the other action lock write. Test: [skips the selected actions write when GitHub answers 409 to the Actions permissions write](test/run.test.mjs)
- After that 409, the command sends the other writes. Test: [sends the writes after the Actions lock when GitHub answers 409 to the Actions permissions write](test/run.test.mjs)
- After that 409, the command names the organization or enterprise policy. Test: [names the org or enterprise policy when GitHub answers 409 to an Actions lock write](test/run.test.mjs)
- The last line of a real run gives the number of changes that it applied. Test: [the last line of a real run gives the number of changes that it applied](test/run.test.mjs)
- After an HTTP 409 on an action lock write, the last line names the skipped writes. Test: [the last line of a run under an Actions policy names the skipped action lock](test/run.test.mjs)
- A failed request does not name a skipped action lock write as applied. Test: [does not name a skipped Actions lock write as applied when a later write fails](test/run.test.mjs)
- An HTTP 409 on any other write still stops the run. Test: [still stops when GitHub answers 409 to a write other than an Actions lock write](test/run.test.mjs)
- On an archived repo, a real run stops before any write. Test: [a real run on an archived repo stops before any write](test/run.test.mjs)
- On an archived repo, a dry run also stops. Test: [a dry run on an archived repo stops with the same message](test/run.test.mjs)

### Plan report

- The plan gives each change as a numbered line under `Changes to <owner/repo>:`. Test: [a dry run lists each change as a numbered line under a heading that names the repo](test/run.test.mjs)
- The question gives the same number of changes as the numbered list. Test: [the question gives the same number of changes as the numbered list](test/run.test.mjs)
- The changes come after the notes and the warnings. Test: [the changes come after the notes and the warnings](test/run.test.mjs)
- A ruleset update names each rule, check and approval that it adds. Test: [a run after the merge of the baseline PR names the rule and the check that the ruleset write adds](test/run.test.mjs)
- A ruleset update with no addition names none. Test: [a bare rerun on a repo with the full baseline names no addition](test/run.test.mjs)
- The requests with no change show as one count line. Test: [a dry run gives the requests with no change as one count line](test/run.test.mjs)
- With `--verbose`, the plan gives each request under `Changes:` or `No change:`, each warning under `Warnings:` and each note under `Notes:`. Test: [a dry run puts a workflow warning under the Warnings heading](test/run.test.mjs)
- The plan uses colour only on a terminal, and not when `NO_COLOR` has a value. Test: [wants no colour when NO_COLOR has a value](test/paint.test.mjs)

### A rerun keeps the installed ruleset

- It keeps the approvals. Test: [a bare rerun keeps the approvals of the installed ruleset](test/run.test.mjs)
- It keeps the signed commits rule and the other protections. Test: [a bare rerun keeps the approvals, checks and signed commits of the installed ruleset together](test/run.test.mjs)
- It keeps the include and exclude branch patterns. Test: [a bare rerun keeps the default branch and release branch patterns of the installed ruleset](test/run.test.mjs)
- A `**` pattern does not match a slash. A `**/*` pattern matches branches with slashes. Test: [a double star directory pattern matches a default branch name that has slashes](test/run.test.mjs)
- It keeps the up-to-date setting of the required checks. Test: [a bare rerun keeps the up-to-date setting that the owner turned off](test/run.test.mjs)
- It keeps the merge limit, timeout and build limit of the merge queue. Test: [a rerun preserves custom merge queue parameters](test/run.test.mjs)
- It keeps the bypass actors. Test: [a rerun keeps the bypass actors of the installed ruleset](test/run.test.mjs)
- It keeps the enforcement. Test: [a rerun keeps the installed enforcement evaluate or disabled](test/run.test.mjs)
- It keeps the review thread resolution and the enforcement on create. Test: [a rerun keeps the review thread resolution that the owner turned off](test/rulesets.test.mjs)
- With `--approvals`, it keeps the installed stale approval and last push settings. Test: [a rerun with approvals keeps the stale approval and last push settings of the installed ruleset](test/run.test.mjs)
- With bypass actors and no other change, it shows `no change` for the ruleset. Test: [a dry run shows no change on the ruleset when the installed ruleset has bypass actors and evaluate enforcement](test/run.test.mjs)
- A dry run shows the ruleset write as a list of the enforcement, the bypass actors, the branches and each rule. Test: [the ruleset list gives each rule, the approvals, the merge methods and the required checks](test/run.test.mjs)
- The ruleset list of a dry run matches the body of the real write. Test: [the ruleset request of a real run equals the request that the preview shows](test/run.test.mjs)
- A dry run shows the bypass actors and the enforcement that it keeps. Test: [a dry run shows the bypass actors and the enforcement that a rerun keeps](test/run.test.mjs)
- With bypass actors, a dry run and a real run send the same ruleset request. Test: [a dry run and a real run send the same ruleset request when the installed ruleset has bypass actors](test/run.test.mjs)

### Bypass actors, enforcement and `--reset`

- A run with `--reset` sends no bypass actor and the enforcement `active`. Test: [a rerun with the reset flag sends no bypass actor and active enforcement](test/run.test.mjs)
- A first run does the same. Test: [a first run sends no bypass actor and active enforcement](test/run.test.mjs)
- With `--approvals` of 1 or more, a first run turns on `dismiss_stale_reviews_on_push` and `require_last_push_approval`. Test: [a first run with approvals dismisses stale approvals and needs an approval of the last push](test/run.test.mjs)
- A run with `--reset` and `--approvals` of 1 or more does the same. Test: [a rerun with the reset flag and approvals turns on the stale approval and last push settings](test/run.test.mjs)
- A dry run with `--reset` names these two settings when they change. Test: [a dry run with the reset flag and approvals names the stale approval and last push settings that it turns on](test/run.test.mjs)
- A dry run with `--reset` names each bypass actor that the write removes. Test: [a dry run with the reset flag names each bypass actor that the ruleset write removes](test/run.test.mjs)
- A dry run with `--reset` names the enforcement change. Test: [a dry run with the reset flag names the enforcement that the ruleset write changes](test/run.test.mjs)
- A dry run with `--reset` names the review thread resolution and the enforcement on create that change. Test: [a dry run with the reset flag names the review thread resolution that it turns on](test/rulesets.test.mjs)
- A dry run names each protection that a ruleset write removes. Test: [a dry run with the reset flag names each protection that the ruleset write removes](test/run.test.mjs)
- A dry run names each merge queue parameter that a ruleset write changes. Test: [a dry run with the reset and merge queue options names each merge queue parameter that changes](test/run.test.mjs)

### Up-to-date rule

- A first run leaves the up-to-date setting of the required checks off. Test: [a first run leaves the up-to-date setting of the required checks off](test/run.test.mjs)
- With `--strict-checks`, a first run turns it on. Test: [a first run with the strict checks flag turns on the up-to-date setting](test/run.test.mjs)
- With `--strict-checks` and no required check, the plan says to give the option again after the merge. Test: [a first run with the strict checks flag and no required check names the run that applies it](test/run.test.mjs)
- A bare rerun keeps the installed setting. Test: [a bare rerun keeps the up-to-date setting that an earlier run turned on](test/run.test.mjs)
- A dry run with `--reset` names the setting that it turns off. Test: [a dry run with the reset flag names the up-to-date setting that the ruleset write turns off](test/run.test.mjs)
- With a merge queue, `--strict-checks` changes nothing, and the plan gives a note. Test: [a merge queue keeps the up-to-date setting off with the strict checks flag, and a note names the reason](test/run.test.mjs)

### Other rulesets named `baseline`

- An organization ruleset or a tag ruleset with the name `baseline` does not change. The command makes a branch ruleset of the repo, and names the other ruleset in a note. Test: [a real run creates a repo ruleset when an organization ruleset is named baseline](test/rulesets.test.mjs)

### Push warning

- It names the bypass actors that the ruleset keeps. Test: [the push warning names the bypass actors when the installed ruleset keeps them](test/run.test.mjs)
- It does not show when the installed ruleset does not enforce its rules. Test: [gives no push warning when the installed ruleset does not enforce its rules](test/run.test.mjs)
- It does not name a workflow that pushes only to a branch other than the default branch. Test: [does not name a workflow that pushes only to a branch other than the default branch](test/run.test.mjs)

### Baseline PR and branch

- The command uses an open PR from `repo-baseline` only when it has the baseline title and targets the default branch. Test: [does not treat an open PR from the branch to another base as the baseline PR](test/run.test.mjs)
- When an open PR from `repo-baseline` to the default branch has another title, the command stops before any write and names the PR. Test: [stops before any write when an open PR from the baseline branch to the default branch has another title](test/run.test.mjs)
- A dry run names that PR. Test: [a dry run names the open PR from the baseline branch that has another title](test/run.test.mjs)
- A rerun after a failed `POST pulls` stops in the same way when the user changed the PR title. Test: [a rerun after a failed pull request write stops before any write when the user changed the PR title](test/run.test.mjs)
- When the PR adds a workflow and the `gh` token has no `workflow` scope, a real run stops before any write. Test: [a real run stops before any write when the PR adds a workflow and the gh token has no workflow scope](test/run.test.mjs)
- A dry run shows the same problem as a warning. Test: [a dry run warns when the PR adds a workflow and the gh token has no workflow scope](test/run.test.mjs)
- A token with no scopes header, such as a fine-grained token, does not stop the run. Test: [a real run goes on when the gh token gives no scopes header, as a fine-grained token does](test/run.test.mjs)
- The command never tells the user to delete the `repo-baseline` branch. Test: [does not tell the user to delete an unrelated branch with the baseline name](test/run.test.mjs)
- When a default branch workflow has its own `Conventional Commits` job on pull requests, the PR leaves out the title workflow. Test: [leaves the title workflow out of the baseline PR when a workflow the repo wrote has a Conventional Commits job](test/run.test.mjs)
- In that case, the PR also leaves out the title script when the contributing guide of the repo does not name it. Test: [leaves the title script out when the repo has its own title job and a guide that does not name the script](test/run.test.mjs)
- The PR leaves out the Dependabot auto-merge workflow when no active protection requires a check. Test: [leaves the auto-merge workflow out when no active protection requires a check](test/run.test.mjs)
- A real run stops before any write when the installed auto-merge workflow has no required check. Test: [a real run stops before any write when the installed auto-merge workflow has no required check](test/run.test.mjs)

### Repo settings

- Auto-merge goes on only when the active `baseline` ruleset or classic branch protection requires a check. Test: [turns on auto-merge when classic branch protection requires a check](test/run.test.mjs)
- An evaluation-only or disabled ruleset does not count as active protection. Test: [an evaluation-only or disabled ruleset does not count as an enforced auto-merge check](test/run.test.mjs)
- The command counts the checks of classic branch protection, but never writes it. Test: [does not write classic branch protection or copy its checks into the ruleset](test/run.test.mjs)
- A run with `--keep` does not send the kept setting. Test: [applies the other repo settings and leaves out the kept setting](test/run.test.mjs)
- With a Renovate config on the default branch, Dependabot security updates stay off. Test: [does not turn on Dependabot security updates when the repo has a Renovate config file](test/run.test.mjs)

### GitHub Actions off

- When GitHub Actions is off, the ruleset does not require the title check. Test: [does not require the title check when GitHub Actions is off on the repo](test/run.test.mjs)
- A check from `--check` stays required. Test: [keeps a check that the user gives with --check when GitHub Actions is off](test/run.test.mjs)
- The plan warns that the workflows of the baseline PR do not run. Test: [a dry run warns that the workflows do not run when GitHub Actions is off](test/run.test.mjs)
- The command sends neither action lock write, so it does not turn on Actions. Test: [does not send the action lock writes when GitHub Actions is off](test/run.test.mjs)

### Merge methods

A rebase-only repo allows rebase merge and not squash merge.

- On a rebase-only repo, a dry run and a real run stop before any write. Test: [a real run on a rebase-only repo stops before any write](test/run.test.mjs)
- The stop message names both merge settings to keep the repo rebase-only. Test: [the rebase-only stop message names both keep options to stay rebase-only](test/run.test.mjs)
- The stop message says that `--keep allow_rebase_merge` alone also turns on squash merge. Test: [the rebase-only stop message says that the rebase keep option alone also turns on squash merge](test/run.test.mjs)
- A run with only `--keep allow_squash_merge` also stops. Test: [a rebase-only repo with only squash merge kept still stops before any write](test/run.test.mjs)
- With both merge settings kept, the run sends no merge setting, and the ruleset allows only rebase merge. Test: [a rebase-only repo with both merge settings kept gets a rebase-only ruleset and no merge setting change](test/run.test.mjs)
- With `--keep allow_rebase_merge`, the ruleset allows the merge methods that the repo allows after the run. Test: [a rebase-only repo with only rebase merge kept gets squash merge and a squash and rebase ruleset](test/run.test.mjs)
- The plan names the merge methods that come from the baseline default apart from the kept ones. Test: [the plan names the merge methods that come from the baseline default apart from the kept ones](test/run.test.mjs)
- The command never sends an empty list of merge methods. Test: [stops before any write when the kept settings leave no merge method](test/run.test.mjs)
- The merge queue uses a merge method that the ruleset allows. Test: [a rebase-only repo with both merge settings kept names the installed squash queue method that it changes](test/run.test.mjs)
- When the ruleset allows only rebase merge, the auto-merge workflow and CONTRIBUTING.md describe rebase merge. Test: [a rebase-only repo with both merge settings kept gets an auto-merge workflow that rebases](test/run.test.mjs)
- A rerun with the same kept merge settings shows no change. Test: [a rerun with both merge settings kept shows no change on each request](test/run.test.mjs)

### Content from the target repo

A collaborator who can merge to the default branch controls the workflows and the ruleset names.

- The report shows each control character from the repo or from GitHub as a visible code. Test: [a dry run prints no control character from a workflow uses value](test/printable.test.mjs)
- An error shows no control character from a GitHub error message. Test: [an error prints no control character from a GitHub error message](test/printable.test.mjs)
- The parser stops a workflow with nested aliases before the scan reads the expanded nodes. The scan shows the workflow as `cannot parse`. Test: [rejects a workflow with nested aliases before it reads the expanded nodes](test/actions.test.mjs)
- The parser reads a long run of spaces in a quoted scalar in linear time. Test: [reads a long run of spaces in a quoted scalar in linear time](test/yaml.test.mjs)
- The job scan reads a long run of spaces in linear time. Test: [reads a job name with a long run of spaces in linear time](test/jobs.test.mjs)
- CI checks each template file with a pinned Prettier version. Test: [the tests workflow checks the template files with a pinned Prettier version](test/workflows.test.mjs)

### Help

- `--help` describes each option of the usage. Test: [the help gives a line that describes each option of the usage](test/help.test.mjs)
- `--help` says that a run without `--dry-run` writes to the repo after the question. Test: [the help says that a run without --dry-run writes to the repo after the prompt](test/help.test.mjs)

### This guide

- The command does not add this guide to a target repo. Test: [the command does not add the agents guide to a target repo](test/agents.test.mjs)

### Fake `gh`

- The fake `gh` fails each request that has no route. A test gives a `null` route, or a route from `absentRoutes()`, for each path that GitHub answers with HTTP 404. Test: [the fake gh fails a read that has no route](test/run.test.mjs)

No test proves that the fake `gh` routes match the real GitHub API.

## Review questions

1. Does the change add or change an API write? Does a dry run show it?
2. Does a real run skip the write when the plan shows `no change`?
3. Does a rerun keep the values that a user set in an earlier run?
4. If the run stops after this write, does the error name the steps that remain?
5. Does a second run after a stopped run finish with no duplicate PR or ruleset?
6. Does the change add a file to `TEMPLATE_PATHS`? Each template file must pass `npx prettier --no-config --check`.
