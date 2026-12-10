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
