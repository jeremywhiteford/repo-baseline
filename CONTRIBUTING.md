# Contributing

This guide is for people who change the repo-baseline CLI. The command adds a different guide to each target repo. That guide is `templates/CONTRIBUTING.md`.

## Run the CLI on your computer

The CLI needs Node 22 or later and the [GitHub CLI](https://cli.github.com/), logged in. It has no dependencies, so you do not need to install anything.

Run it from a clone of this repo. Use `--dry-run` to see the plan. A dry run reads the target repo and changes nothing.

```sh
node bin/repo-baseline.mjs owner/repo --dry-run
```

Use a repo that you own for a real run. A real run changes the settings of the repo and opens a PR.

## Run the tests

```sh
node --test 'test/*.test.mjs'
```

The tests use a fake `gh`, so they make no calls to GitHub.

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
  I -- no --> K{Files to add?}
  K -- yes --> L[Open the baseline PR]
  K -- no --> M[Write the settings and the ruleset]
  L --> M
  M --> N([Done])
  L -.-> O[Merge the baseline PR]
  O -.-> P[Run the command again]
  P -.-> Q[Title check is required]
```

The same steps as text:

1. `parseArgs()` reads the options.
2. With `--compare`, `compareTemplates()` reads the repo and its rulesets. It compares each template file with the file in the repo, prints the result, and stops. It sends no write.
3. `plan()` reads the GitHub state. This state includes the repo, the default branch, the rulesets, the template files and the workflows.
4. `plan()` builds the list of requests. `settingsRequests()` gives the repo settings, and `rulesetBody()` gives the body of the `baseline` ruleset.
5. `readStates()` reads the current value of each request. `reportPlan()` prints the plan, and it shows `no change` for each request that GitHub already matches.
6. With `--dry-run`, the run stops here.
7. If the repo does not have each template file, `openPullRequest()` commits the missing files to the `repo-baseline` branch. Then it opens the baseline PR. It opens no PR when the `repo-baseline` branch already exists.
8. `applyRequests()` sends each request that the plan shows as a change directly to GitHub. These requests are the repo settings and the `baseline` ruleset. They do not wait for the baseline PR.
9. `titleCheckStatus()` reads `.github/workflows/conventional-commits.yml` on the default branch. The ruleset requires the `Conventional Commits` check only when that workflow is there. A required check with no workflow would block each PR.
10. The first run adds the workflow in the baseline PR, so the workflow is not on the default branch yet. Merge the baseline PR, then run the command again to require the check.

## Change a template file

`TEMPLATE_SOURCES` in `src/template.mjs` lists each file that the command adds to a target repo. Each key is the path in the target repo, and each value is the source path in this repo. A file with no entry is not a template file.

- A shared file has the same path as its source. A change to a shared file changes this repo and each new target repo.
- `templates/CONTRIBUTING.md` becomes `CONTRIBUTING.md` in the target repo. Put each other file that must be different in the target repo under `templates/`, at its path in the target repo.
- On a repo with no ruleset, the command removes the `## Branch rules` section from the target guide. Put each claim about the ruleset in that section.

Each template file must pass the Prettier defaults. Prettier is not a dependency of this repo:

```sh
npx prettier --no-config --check .github/workflows/conventional-commits.yml .github/workflows/dependabot-auto-merge.yml .github/scripts/check-conventional-title.mjs .github/dependabot.yml .github/pull_request_template.md templates/CONTRIBUTING.md SECURITY.md
```

## Open a pull request

Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) for the PR title, for example `fix: skip writes that the plan reports as unchanged`. The repo uses squash merge, and GitHub uses the PR title as the commit title. Check a title on your computer:

```sh
node .github/scripts/check-conventional-title.mjs 'fix: correct the total'
```

Fill in the sections of the PR template. End the PR body with `Closes #<issue>` to close the issue when the PR merges.
