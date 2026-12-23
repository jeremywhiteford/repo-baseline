# Contributing

This guide is for people who change the repo-baseline CLI. The guide that the command adds to a target repo is `templates/CONTRIBUTING.md`.

## Run the CLI on your computer

The CLI needs Node 22 or later and the [GitHub CLI](https://cli.github.com/), logged in. It has no dependencies. From a clone of this repo, a dry run shows the plan and changes nothing:

```sh
node bin/repo-baseline.mjs owner/repo --dry-run
```

A real run changes the repo settings and opens a PR. Use a repo that you own.

## Run the tests

The tests use a fake `gh`, so they make no calls to GitHub.

```sh
node --test 'test/*.test.mjs'
```

The suite takes about 140 s. [AGENTS.md](AGENTS.md) maps the code and links each guarantee to its test. The [integration scenarios](test/integration/README.md) run the CLI on real repos.

## How a run works

The diagram shows the control flow of `run()` in `src/run.mjs`. The dotted part happens after the run, when you merge the baseline PR.

```mermaid
flowchart TD
  A[Parse the options] --> B{"--compare?"}
  B -- yes --> C[Read the repo]
  C --> D[Compare the template files]
  D --> E([Stop with no writes])
  B -- no --> F[Read the GitHub state]
  F --> G[Build the plan]
  G --> H[Print the plan]
  H --> I{"--dry-run?"}
  I -- yes --> J([Stop with no writes])
  I -- no --> R{"Answer y, or --yes?"}
  R -- no --> S([Stop with no writes])
  R -- yes --> K{Files to add?}
  K -- yes --> L[Open the baseline PR]
  K -- no --> M[Write the settings and the ruleset]
  L --> M
  M --> N([Done])
  L -.-> O[Merge the baseline PR]
  O -.-> P[Run the command again]
  P -.-> Q[Title check is required]
```

1. `parseArgs()` reads the options.
2. With `--compare`, `compareTemplates()` compares each template file with the file in the repo, prints the result, and stops with no write.
3. `plan()` reads the repo, the default branch, the rulesets, the template files and the workflows.
4. `plan()` builds the list of requests. `settingsRequests()` gives the repo settings, and `rulesetBody()` gives the body of the `baseline` ruleset.
5. `readStates()` reads the current value of each request. `reportPlan()` prints the plan. By default it gives the numbered changes and a count of the requests that GitHub already matches. With `--verbose`, it gives each request, with `no change` for each request that GitHub already matches.
6. With `--dry-run`, the run stops here. Otherwise `confirm()` asks the user to apply the plan. Only `y` or `yes` goes on. `--yes` skips the question, and a run with no terminal needs it.
7. If template files are missing, `pullRequestSteps()` gives the steps that commit them to the `repo-baseline` branch and open the baseline PR. When the branch has the baseline commit and no open baseline PR, the only step opens the PR. It opens no PR when the branch has a different head commit.
8. `applyRequests()` sends each changed request to GitHub. It does not wait for the baseline PR.
9. `titleCheckStatus()` reads `.github/workflows/conventional-commits.yml` on the default branch. `titlePlan()` also counts a job named `Conventional Commits` that runs on pull requests in any other workflow on the default branch. The ruleset requires the `Conventional Commits` check only when one of these workflows has that job, because a required check with no job blocks each PR.
10. When no workflow has the job, the first run adds the title workflow in the baseline PR. Merge the PR, then run the command again to require the check. When another workflow has the job, the baseline PR leaves out the title workflow, and the first run requires the check.

## Change a template file

`TEMPLATE_SOURCES` in `src/template.mjs` maps each path in the target repo to its source path in this repo.

- A shared file has the same path as its source. A change to it changes this repo and each new target repo.
- A file that must differ in the target repo goes under `templates/`, at its target path. For example, `templates/CONTRIBUTING.md` becomes `CONTRIBUTING.md`.
- On a repo with no ruleset, the command removes the `## Branch rules` section from the target guide. Put each claim about the ruleset in that section.

Each template file must pass the Prettier defaults:

```sh
npx prettier@3.10.2 --no-config --check .github/workflows/conventional-commits.yml .github/workflows/dependabot-auto-merge.yml .github/scripts/check-conventional-title.mjs .github/dependabot.yml .github/pull_request_template.md templates/CONTRIBUTING.md SECURITY.md
```

## Open a pull request

The repo uses squash merge, so the PR title becomes the commit title. Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) for it. Check a title on your computer:

```sh
node .github/scripts/check-conventional-title.mjs 'fix: correct the total'
```

Fill in the PR template. End the PR body with `Closes #<issue>` to close the issue when the PR merges.

## Make a release

[RELEASING.md](RELEASING.md) gives the release steps.

For a security fix, follow the [maintainer advisory workflow](docs/security-advisories.md) to prepare the fix privately, merge it, release it and publish the advisory.
