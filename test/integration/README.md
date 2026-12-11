# Integration scenarios

These tests run the real CLI against real GitHub repos. Each run creates a new public repo for each scenario, runs `bin/repo-baseline.mjs` on it, and then reads the repo to check the result.

The default unit suite does not run these tests. `node --test 'test/*.test.mjs'` stays offline. The guard logic has offline unit tests in `test/integration-guard.test.mjs`, `test/integration-request-log.test.mjs` and `test/integration-runner.test.mjs`.

## The token

The runner reads the token from `REPO_BASELINE_INTEGRATION_TOKEN`. It stops before the first request when the variable is not set.

Use a token of an account or organization that holds only test repos. GitHub cannot limit a token to repo names, so the owner is the limit.

### A fine-grained token

Make a fine-grained personal access token with these values:

| Field | Value | Use |
|---|---|---|
| Resource owner | The account or organization that holds the test repos | The runner creates each target under this owner. |
| Repository access | All repositories | The runner creates a new repo for each scenario. A token with selected repositories cannot get access to a repo that does not exist yet. |
| Administration | Read and write | Create and delete the target, and change its settings, rulesets, security settings, and Actions permissions. |
| Contents | Read and write | Add the fixture commit, read files, add the baseline branch and commit, and squash merge the baseline PR. |
| Pull requests | Read and write | Open and read the baseline PR. |
| Workflows | Read and write | Add files under `.github/workflows`. |
| Checks | Read-only | Read the check runs of the fixture jobs. |
| Metadata | Read-only | GitHub adds this permission to each fine-grained token. |

The token needs no account permission. "All repositories" gives the token access to each repo of the owner. The runner guards in [The guards](#the-guards) keep the writes on the generated test repos.

An organization owner must allow fine-grained tokens for the organization.

### A classic token

A classic token needs these scopes:

- `repo` to create a repo and change its settings.
- `workflow` to add files under `.github/workflows`.
- `delete_repo` to delete each target after the scenario passes.

In GitHub Actions, the workflow reads the token from the repo secret `REPO_BASELINE_INTEGRATION_TOKEN`. The secret is not set yet, so the workflow fails at its first step with a clear message.

## Run the scenarios on your computer

```sh
REPO_BASELINE_INTEGRATION_TOKEN=<token> node test/integration/run.mjs --owner <owner> --scenario fresh
```

| Option | Use |
|---|---|
| `--owner <owner>` | The account or organization that holds the test repos. In GitHub Actions, the default is the owner of this repo. |
| `--scenario <name>` | A scenario from the table below, or `all`. You can give the option more than one time. |
| `--keep-repos` | Do not delete the target repos after the run. |

## Run the scenarios in GitHub Actions

Open the **Integration** workflow on the Actions tab, select **Run workflow**, and select a scenario. The workflow runs only when a person starts it. It does not run on a pull request or a push.

## The scenarios

| Scenario | Fixture | What the scenario checks |
|---|---|---|
| `fresh` | A new repo with a README | One run adds the `baseline` ruleset, the repo settings, and one baseline PR. |
| `protected` | A repo with a `baseline` ruleset: 2 approvals, signed commits, and the `Tests` check | One run keeps the approvals, the signed commits rule, and the check. |
| `monorepo` | A repo with npm workspaces `packages/api` and `packages/web`. Each workspace runs `node --test`. The `CI` workflow has the jobs `API tests` and `Web tests`. The `Release` workflow runs on a push to the default branch. The web test fails at the start. | See [The monorepo scenario](#the-monorepo-scenario). |
| `rerun` | The `protected` fixture | A second run sends no write, and the ruleset keeps the protections. |
| `partial-failure` | The `fresh` fixture | The first run fails at `POST repos/<target>/rulesets`. The second run finishes and opens no second branch or PR. |

## The monorepo scenario

The `monorepo` scenario uses the rules of the baseline on real PRs:

1. The CLI runs with `--check "API tests" --check "Web tests"`. It adds the ruleset and opens the baseline PR.
2. The runner waits for the two jobs on the head commit of the PR. `Web tests` fails.
3. The runner tries to squash merge the PR. GitHub must refuse the merge with HTTP 405, and the refusal must name the required `Web tests` check. The PR must stay open at the same head commit, and `Web tests` must show `failure` on that commit. Any other result fails the scenario, for example HTTP 500, HTTP 401, a rate limit, or a new head commit. The error gives the HTTP status and the reason, on one line.
4. The runner pushes a fix for the web test to the baseline PR. It waits for the two jobs on the new head commit, and both pass.
5. The runner squash merges the PR at that commit.
6. The runner reads each template file on the merge commit, and makes sure that the merge commit is a squash commit.
7. The runner waits for the `Release` job on the merge commit. The job runs the tests and `npm pack --dry-run` for each workspace.
8. The CLI runs again with the same options. The ruleset then requires the `Conventional Commits` check.
9. The CLI runs one more time. The scenario fails if this run sends a write.

Each wait stops after 15 minutes. On a timeout or a failure, the error gives the commit SHA and each job with its state and run URL.

## The guards

The runner does these checks:

1. It refuses each target whose name does not have the generated form `repo-baseline-test-<scenario>-<run-id>`. The scenario is a name from the table above. The run ID is `<digits>-<digits>` or `local-<hex>`. It also refuses each target whose owner is not `--owner`.
2. Before the first write to a target, it reads the repo through the API. The full name, the owner, and the name must match, and the token must have admin access.
3. It checks the target identity again before it deletes the target.
4. A shim named `gh` records the method and path of each request that the CLI sends. The shim does not record the request body or the token. The shim calls the real `gh` with the `PATH` from before the shim, so that a `gh` wrapper script does not call the shim again.
5. The scenario fails when the request log of a CLI run is missing, empty, unreadable, truncated, or not valid JSON. It also fails when a line is not a request record with a method and a path. The error names the CLI run and the line, but it does not show the content of the line. When the CLI stops before it writes a log, the error keeps the CLI error.
6. A run with no writes must have a read of `repos/<target>` in its log. Without this read, the log does not prove that the run sent no writes.
7. The scenario fails when the CLI sends a write outside the target repo or sends a `DELETE` request.
8. After the CLI runs, the runner reads the repo state with its own requests. The scenario fails when the repo has two `baseline` rulesets or two baseline PRs.

The `partial-failure` scenario uses the shim to fail one request. The variable `INJECT_FAILURE` names the request, for example `POST repos/<target>/rulesets`.

## Runs at the same time

Each target name includes the run ID, for example `repo-baseline-test-fresh-1234567-1`. A local run uses a random ID, for example `repo-baseline-test-fresh-local-1a2b3c4d`. Two runs at the same time use different repos.

## The summary

At the end, the runner writes one JSON line for each scenario. Each line has the tested revision, the scenario, the outcome, and the reason for a failure or a skip. The runner removes the token and each token-shaped string from the summary. In GitHub Actions, the runner also adds the lines to the job summary.

A scenario is `skipped` when the owner plan does not allow the fixture, for example a ruleset.

## Clean up after a failure

The runner keeps the target repo of each failed scenario, so that you can look at it. The runner writes the delete command for each kept repo.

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

The owner can hold other repos whose names start with `repo-baseline-test-`, for example permanent test repos. The runner never writes to or deletes such a repo. Delete only repos with the generated form `repo-baseline-test-<scenario>-<run-id>`.
