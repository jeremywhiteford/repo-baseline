# repo-baseline

[![Tests workflow status on main](https://github.com/jeremywhiteford/repo-baseline/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/jeremywhiteford/repo-baseline/actions/workflows/tests.yml?query=branch%3Amain) [![Latest published release](https://img.shields.io/github/v/release/jeremywhiteford/repo-baseline)](https://github.com/jeremywhiteford/repo-baseline/releases/latest) [![MIT license](https://img.shields.io/github/license/jeremywhiteford/repo-baseline)](LICENSE)

One command gives a GitHub repo a standard set of rules, settings, and CI checks. Use it on a new repo or on a repo that you already have.

It is for a solo developer or the team admin of an organization who starts new repos often and wants the same setup on each repo. Anyone else can use it too.

A run changes three things on GitHub:

- **Merge rules.** Each change to the default branch must go through a pull request (PR). Force pushes and branch deletion are blocked. A PR can also need approvals or checks that pass.
- **Settings.** The command turns on squash merge, Dependabot, and the security features of your GitHub plan. It also limits which actions GitHub Actions can run. [What it changes](docs/what-it-changes.md) gives each setting.
- **Files.** The command opens the baseline PR with the missing workflow and contributor files. It never changes a file that the repo already has.

The rules and the settings change during the run. The files get to the default branch only when you merge the baseline PR. A preview (`--dry-run`) shows each change and sends no write. A real run shows the same plan, then asks `Apply these N changes to owner/repo? [y/N]` before the first write.

The command adds no tests for your app. To require your tests on each PR, give the check name from the CI workflow of your repo to `--check`.

Go to the steps for your task:

- [Start a new repo](#quickstart-for-a-new-repo)
- [Preview the changes to an existing repo](#quickstart-for-an-existing-repo)
- [Check the tested repo types and known gaps](COMPATIBILITY.md)
- [Read the other docs](#documentation)
- [Contribute to the CLI](CONTRIBUTING.md)

The command needs Node 22 or later and the [GitHub CLI](https://cli.github.com/) 2.106.1 or later, logged in with admin access to the repo. [COMPATIBILITY.md](COMPATIBILITY.md) gives the `gh` versions that the tests used. The `gh` token needs the `workflow` scope to add the workflow files. Run `gh auth refresh -s workflow` to add it. Before a run adds a workflow file, the command checks the scope of a classic token and stops before any write when the scope is missing.

## Trust and verification

The command needs admin access because it changes the repo on GitHub. A dry run reads the repo settings, the rulesets, the files, and the workflows on the default branch. It sends no write.

- To check a release before you run it, follow [Verify the release before you run it](docs/security.md#verify-the-release-before-you-run-it).
- To check the command yourself, read and run [the tests](#run-the-tests). The tests use a fake `gh` and make no calls to GitHub.
- The [releases page](https://github.com/jeremywhiteford/repo-baseline/releases) gives the commit of each release.
- [COMPATIBILITY.md](COMPATIBILITY.md) lists the repo types that the command ran on, and the known gaps.
- To undo a run, save the repo state before the run with the steps in [RECOVERY.md](RECOVERY.md).
- To report a security problem in private, follow the steps in [SECURITY.md](SECURITY.md).

## Quickstart for a new repo

These steps start from a new public repo with a README and no workflows. For a private repo, read [Public and private repos](docs/what-it-changes.md#public-and-private-repos) first. [A real run](docs/real-run.md) shows each step on a public repo.

> [!WARNING]
> The first run allows only actions that GitHub owns, each pinned to a full commit SHA. A CI workflow that you add later with `actions/checkout@v4` or with a third-party action then does not start. [Allow another action](docs/what-it-changes.md#allow-another-action) gives the steps, and the `--keep actions` option skips the lock.

1. Create the repo with a README. The command needs one commit on the default branch.

   ```sh
   gh repo create owner/repo --public --add-readme
   ```

2. Do a dry run, and read the plan.

   ```sh
   npx github:jeremywhiteford/repo-baseline#v1.0.0 owner/repo --dry-run
   ```

3. Run the command. It shows the plan and asks you to apply it. Answer `y`. It then opens the baseline PR and adds the `baseline` ruleset. The ruleset requires no check yet, so the baseline PR can merge.

   ```sh
   npx github:jeremywhiteford/repo-baseline#v1.0.0 owner/repo
   ```

4. Merge the baseline PR. The PR needs no approvals.

   ```sh
   gh pr merge repo-baseline --squash -R owner/repo
   ```

5. Run the same command again, and answer `y`. The ruleset then requires the `Conventional Commits` check on each PR.

   ```sh
   npx github:jeremywhiteford/repo-baseline#v1.0.0 owner/repo
   ```

The `#v1.0.0` tag pins the command to one release. [Pin the version](docs/security.md#pin-the-version) tells you why the tag is safe.

### Add a required check

Add a check only after you see it report on a PR. A required check that never reports blocks every PR.

1. Add your CI workflow, open a PR, and let the workflow run.
2. Copy the check name that GitHub shows on the PR.
3. Give the name to `--check`. This example requires a check named `Tests`:

   ```sh
   npx github:jeremywhiteford/repo-baseline#v1.0.0 owner/repo --check Tests
   ```

A later run without `--check` keeps the check.

## Quickstart for an existing repo

Before the real run, save the settings and the rulesets of the repo, so that you can undo the run. [RECOVERY.md](RECOVERY.md) gives the steps to save and to restore them.

1. Run the command with `--dry-run`, and read the plan.

   ```sh
   npx github:jeremywhiteford/repo-baseline#v1.0.0 owner/repo --dry-run
   ```

   The plan gives the notes and the warnings first. The numbered changes come last, just above the question of a real run. The lines below are an example. The `Notes:` line comes from a real dry run.

   ```text
   Notes:
   Action permissions not changed because of: actions/checkout@v7 (not pinned to a full commit SHA), amannn/action-semantic-pull-request@v6 (not pinned to a full commit SHA, not owned by GitHub).

   No change: 5 requests already match the baseline. Run with --verbose to list them.

   Changes to owner/repo:
     1. Open a PR that adds:
        CONTRIBUTING.md
     2. Change the repo settings:
        delete_branch_on_merge: false -> true
   ```

   - `Open a PR that adds` names each file that goes into the baseline PR. After a run that stopped before it opened the PR, the line is `Open the baseline PR from the branch repo-baseline` instead.
   - `Change the repo settings` gives each repo setting that changes, with its old and new value. The command applies the setting during the run.
   - `not changed because of` names a change that the command skips, and the reason.
   - `--verbose` shows each API request of the plan, also the requests with no change.

   The `baseline` ruleset also applies during the run. Read [Existing repos and monorepos](docs/existing-repos.md) for the risks to CI and release workflows.

2. Fix each problem that these plan lines name under `Warnings:`, because the real run breaks the workflow or the PR:

   - `These workflows have no permissions: block`
   - `These workflows look like they push to the default branch`
   - `The merge queue waits for each required check`

   A `not changed because of` line does not block the run. The command skips that change until you fix the cause and run it again.

   Then run the command without `--dry-run`. It shows the plan again and asks you to apply it. After you answer `y`, it applies the settings and the ruleset, and opens the baseline PR.

   ```sh
   npx github:jeremywhiteford/repo-baseline#v1.0.0 owner/repo
   ```

3. Merge the baseline PR.

   ```sh
   gh pr merge repo-baseline --squash -R owner/repo
   ```

4. Run the same command again. The ruleset then requires the `Conventional Commits` check on each PR. To require a check from your CI, read [Add a required check](#add-a-required-check).

## Options

| Option | Effect |
|---|---|
| `--check <name>` | Adds a required status check that GitHub Actions must report. Use the job name that GitHub shows on a PR. Repeat the option for each check. |
| `--app-check <app-id>:<name>` | Adds a required status check that the GitHub App with this ID must report, such as a check from an external CI service. Repeat the option for each check. To require one check name from two apps, give the name with each app. |
| `--approvals <n>` | Sets the number of approvals that a PR needs, from 0 to 10. The default is 0. With no bypass actor, any value above 0 blocks a solo owner from merging their own PRs. |
| `--merge-queue` | Adds a merge queue to the ruleset of a public organization repo. See [Merge queue](docs/what-it-changes.md#merge-queue). |
| `--keep <setting>` | Leaves the repo setting as it is. Use `allow_rebase_merge`, `allow_squash_merge`, `has_projects`, or `has_wiki`. Use `actions` to skip the action lock, so that the repo keeps its Actions permissions. Give the option on each run. See [Keep a repo setting](docs/what-it-changes.md#keep-a-repo-setting). |
| `--strict-checks` | Requires a PR branch to be up to date with the default branch before a merge. The setting is off by default. It needs a required check, so on a first run give it again after the baseline PR merges. A merge queue replaces it. See [ADR 12](docs/adr/0012-up-to-date-rule-off-by-default.md). |
| `--reset` | Makes the `baseline` ruleset from the options of this run only. See [Remove protections](docs/existing-repos.md#remove-protections). |
| `--dry-run` | Stops after the plan, and sends no write. The plan gives each change as a numbered line, and the number of requests that already match the repo. It shows the `baseline` ruleset as a list of its rules. On a terminal, the plan uses colour. Set `NO_COLOR` to turn the colour off. A real run shows the same plan, then asks before it sends the writes. Give `--yes` to apply the plan with no question. A real run with no terminal, such as a script or a CI job, stops before any write without `--yes`. |
| `--verbose` | Shows each API request of the plan with its body, also each request with `no change`. The plan puts each request under `Changes:` or `No change:`, each warning under `Warnings:`, and each note under `Notes:`. |
| `--compare` | Shows which template files in the repo are different from the current templates, and sends no write. See [Compare the template files](docs/existing-repos.md#compare-the-template-files). |
| `--help`, `-h`, `--version` | `--help` and `-h` show the usage and a line for each option. `--version` shows the version. Each one stops before it reads the repo. |

The command exits with code 1 when an error occurs, and writes the message to stderr. An answer other than `y` or `yes` to the question also stops the run with code 1 and no change. Otherwise it exits with code 0. When the repo already matches the baseline, a real run does not ask, and says so.

A run without `--reset` keeps the ruleset values of earlier runs. [Run it again](docs/existing-repos.md#run-it-again) lists them.

The plan shows the app that must report each required check. An installed check with no app shows as `from any app`, and a second run keeps it that way.

## Documentation

- [What it changes](docs/what-it-changes.md): the files, the ruleset, the repo settings, and the merge queue.
- [Existing repos and monorepos](docs/existing-repos.md): the risks, reruns, `--reset`, and `--compare`.
- [Security](docs/security.md): pin and verify a release, and the trust model of the title check.
- [A real run](docs/real-run.md): each quickstart step on a real public repo.
- [RECOVERY.md](RECOVERY.md): save the repo state before a run, and restore it.
- [COMPATIBILITY.md](COMPATIBILITY.md): the tested repo types and the known gaps.
- [Engineering decisions](docs/adr/README.md): each design decision, its trade-off, and its evidence.

## Run the tests

```sh
node --test 'test/*.test.mjs'
```

## Licence

[MIT](LICENSE)
