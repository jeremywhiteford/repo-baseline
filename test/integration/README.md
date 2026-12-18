# Integration scenarios

These tests run the real CLI against real GitHub repos. For each scenario, the runner creates a new public repo, runs `bin/repo-baseline.mjs` on it, and reads the repo to check the result.

The unit suite `node --test 'test/*.test.mjs'` does not run them and stays offline. The guard logic has offline unit tests in `test/integration-guard.test.mjs`, `test/integration-request-log.test.mjs` and `test/integration-runner.test.mjs`.

## The token

The runner reads the token from `REPO_BASELINE_INTEGRATION_TOKEN`, and stops before the first request when it is not set. Use a token of an account or organization that holds only test repos. GitHub cannot limit a token to repo names, so the owner is the limit.

### A fine-grained token

| Field | Value | Use |
|---|---|---|
| Resource owner | The owner of the test repos | The runner creates each target under this owner. |
| Repository access | All repositories | A token with selected repositories cannot get access to a repo that does not exist yet. |
| Administration | Read and write | Create and delete the target, and change its settings, rulesets, security settings, and Actions permissions. |
| Contents | Read and write | Add the fixture commit, read files, add the baseline branch and commit, and squash merge the baseline PR. |
| Pull requests | Read and write | Open and read the baseline PR. |
| Workflows | Read and write | Add files under `.github/workflows`. |
| Checks | Read-only | Read the check runs of the fixture jobs. |
| Metadata | Read-only | GitHub adds it to each fine-grained token. |

The token needs no account permission. [The guards](#the-guards) keep the writes on the generated test repos. An organization owner must allow fine-grained tokens.

### A classic token

- `repo` to create a repo and change its settings.
- `workflow` to add files under `.github/workflows`.
- `delete_repo` to delete each target after the scenario passes.

### The token in GitHub Actions

These rules apply to both token types. The job reads the secret `REPO_BASELINE_INTEGRATION_TOKEN` from the `integration` environment. The job waits until a required reviewer of the environment approves the run. Without the secret, the job fails at its first step and names the secret.

## Run the scenarios on your computer

```sh
REPO_BASELINE_INTEGRATION_TOKEN=<token> node test/integration/run.mjs --owner <owner> --scenario fresh
```

| Option | Use |
|---|---|
| `--owner <owner>` | The owner of the test repos. In GitHub Actions, the default is the owner of this repo. |
| `--scenario <name>` | A scenario from the table below, or `all`. You can give it more than one time. |
| `--keep-repos` | Do not delete the target repos after the run. |

## Run the scenarios in GitHub Actions

On the Actions tab, open the **Integration** workflow, select **Run workflow**, and select a scenario. The workflow runs only when a person starts it.

## The scenarios

| Scenario | Fixture | What the scenario checks |
|---|---|---|
| `fresh` | A new repo with a README | One run adds the `baseline` ruleset, the repo settings, and one baseline PR. |
| `protected` | A `baseline` ruleset with 2 approvals, signed commits, and the `Tests` check | One run keeps the approvals, the signed commits rule, and the check. |
| `monorepo` | npm workspaces `packages/api` and `packages/web`, each with `node --test`. The `CI` workflow has the jobs `API tests` and `Web tests`. The `Release` workflow runs on a push to the default branch. The web test fails at the start. | See [The monorepo scenario](#the-monorepo-scenario). |
| `rerun` | The `protected` fixture | The flow waits until a dry run shows no change, for at most 2 minutes. Then a second run sends no write, and the ruleset keeps the protections. |
| `partial-failure` | The `fresh` fixture | The first run fails at `POST repos/<target>/rulesets`. The second run finishes and opens no second branch or PR. |

## The monorepo scenario

1. The CLI runs with `--check "API tests" --check "Web tests"`. It adds the ruleset and opens the baseline PR.
2. The runner waits for the two jobs on the head commit of the PR. `Web tests` fails.
3. The runner tries to squash merge the PR. GitHub must refuse with HTTP 405 and name the required `Web tests` check. The PR must stay open at the same head commit, with `Web tests` in `failure`. Any other result fails the scenario, for example HTTP 500, HTTP 401, a rate limit, or a new head commit. The error gives the HTTP status and the reason on one line.
4. The runner pushes a fix for the web test. Both jobs pass on the new head commit.
5. The runner squash merges the PR at that commit.
6. The runner reads each template file on the merge commit, and makes sure that it is a squash commit.
7. The runner waits for the `Release` job on the merge commit. The job runs the tests and `npm pack --dry-run` for each workspace.
8. The CLI runs again with the same options. The ruleset then requires the `Conventional Commits` check.
9. The runner waits until a dry run with the same options shows no change, for at most 2 minutes. GitHub can give the old value of a setting for a short time after a write.
10. The CLI runs one more time. The scenario fails if this run sends a write.

Each wait for a job stops after 15 minutes. On a timeout or a failure, the error gives the commit SHA and each job with its state and run URL.

## The guards

1. The runner refuses a target whose owner is not `--owner`, or whose name is not `repo-baseline-test-<scenario>-<run-id>`. The scenario comes from the table above. The run ID is `<digits>-<digits>` or `local-<hex>`.
2. Before the first write to a target, the runner reads the repo. The full name, the owner, and the name must match, and the token must have admin access.
3. The runner checks the target identity again before it deletes the target.
4. A shim named `gh` records the method and path of each CLI request, without the body or the token. The shim calls the real `gh` with the `PATH` from before the shim, so that a `gh` wrapper does not call the shim again.
5. The scenario fails when the request log of a CLI run is missing, empty, unreadable, truncated, or not valid JSON, or has a line with no method and path. The error names the CLI run and the line, but not its content. When the CLI stops before it writes a log, the error keeps the CLI error.
6. A run with no writes must log a read of `repos/<target>`. Without it, the log does not prove that the run sent no writes.
7. The shim refuses a write outside the target repo and a `DELETE` request before it calls the real `gh`. The scenario then fails.
8. After the CLI runs, the runner reads the repo itself. The scenario fails when the repo has two `baseline` rulesets or two baseline PRs.

For `partial-failure`, the shim fails the request that `INJECT_FAILURE` names, for example `POST repos/<target>/rulesets`.

## Runs at the same time

Each target name includes the run ID, for example `repo-baseline-test-fresh-1234567-1`, or `repo-baseline-test-fresh-local-1a2b3c4d` for a local run. Two runs at the same time use different repos.

## The summary

The runner writes one JSON line for each scenario, with the tested revision, the scenario, the outcome, and the reason for a failure or a skip. It removes the token and each token-shaped string. In GitHub Actions, it also adds the lines to the job summary.

A scenario is `skipped` when the owner plan does not allow the fixture, for example a ruleset.

## Clean up after a failure

The runner keeps the target repo of each failed scenario, and writes the delete command for it.

1. List the test repos of the owner:

   ```sh
   gh repo list <owner> --limit 200 --json name --jq '.[].name | select(test("^repo-baseline-test-(fresh|protected|monorepo|rerun|partial-failure)-(local-[0-9a-f]+|[0-9]+-[0-9]+)$"))'
   ```

2. Delete each test repo that you do not need:

   ```sh
   gh repo delete <owner>/repo-baseline-test-<scenario>-<run-id> --yes
   ```

3. If `gh` refuses the delete, give your login the `delete_repo` scope, then try again:

   ```sh
   gh auth refresh -s delete_repo
   ```

The runner never writes to or deletes another repo whose name starts with `repo-baseline-test-`. Delete only repos with the generated form.
