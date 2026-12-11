# Compatibility results

This file lists the repo types that a person ran the CLI on, the release that ran, and the result. Last check: 2026-12-11.

## Results

Unless a row says otherwise, all runs used gh 2.106.1 and Node 26.13.0. "Free plan" means a personal account on the GitHub Free plan. "Org plan" means an organization plan that allows a ruleset on a private repo. Each test repo held synthetic content only.

| Scenario | Tag | Date | Plan limits | Result | Evidence |
|---|---|---|---|---|---|
| Fresh public repo with a README only | v0.2.1 | 2026-12-10 | Free plan | Pass | [A real run](README.md#a-real-run) on [jeremywhiteford/repo-baseline-example](https://github.com/jeremywhiteford/repo-baseline-example) |
| Fresh public repo with a README only | v0.3.3 | 2026-12-10 | Free plan | Pass | [Matrix on v0.3.3][matrix] |
| Fresh private repo with a README only | v0.3.3 | 2026-12-10 | Free plan: no ruleset, no secret scanning, no CodeQL | Pass. The run applies no ruleset and names each skip. | [Matrix on v0.3.3][matrix] |
| Existing protected repo with custom files and a `baseline` ruleset | v0.3.3 | 2026-12-10 | Free plan | Pass. The ruleset keeps 2 approvals, signed commits, and 2 checks. The custom files stay. A solo owner cannot merge the baseline PR. | [Matrix on v0.3.3][matrix] |
| Monorepo with npm workspaces, 2 CI jobs, and a simulated release | v0.3.3 | 2026-12-10 | Free plan | Pass. The CI jobs and the release workflow pass after the baseline. | [Matrix on v0.3.3][matrix] |
| Rerun after the baseline PR merges | v0.3.3 | 2026-12-10 | Free plan | Pass. One run adds the Conventional Commits check. The next run sends no write. | [Matrix on v0.3.3][matrix] |
| Setup interrupted after the PR and before the ruleset write | v0.3.3 | 2026-12-10 | Free plan | Pass. The error names the steps that remain. The retry opens no second PR. | [Matrix on v0.3.3][matrix] |
| Rerun on public and private repos already at the baseline | v0.3.3 | 2026-12-10 | Free plan and org plan | Pass. Each request shows `no change`, and the run sends no write. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Existing org repos with a second ruleset on the default branch, public and private | v0.3.3 | 2026-12-10 | Org plan | Pass. Both rulesets stay the same, with the merge queue and the checks. The plan names the second ruleset. `--reset --dry-run` named a turned-off setting as a removal ([#118](https://github.com/jeremywhiteford/repo-baseline/issues/118)). | [Steps to reproduce](#steps-for-an-existing-repo) |
| Rerun on public and private repos already at the baseline | v0.3.4 | 2026-12-10 | Free plan and org plan | Pass. Each request shows `no change`, and the run sends no write or second PR. `--compare` sends no write. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Existing org repos with a second ruleset on the default branch, public and private | v0.3.4 | 2026-12-10 | Org plan | Pass. Both rulesets stay the same. `--reset --dry-run` names only the merge queue and the `Tests` check as removals. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Dry run and `--compare` on the public example after its v0.2.1 setup | v0.3.4 | 2026-12-10 | Free plan | Pass. Each request shows `no change`. The repo state stays the same. | [jeremywhiteford/repo-baseline-example](https://github.com/jeremywhiteford/repo-baseline-example) |
| Release verification in the README | v0.3.4 | 2026-12-10 | None | Pass. `gh release verify` passes, and `npx` starts at the attested commit. | [Verify the release](README.md#verify-the-release-before-you-run-it) |
| Rerun on public and private repos already at the baseline | v0.3.5 | 2026-12-10 | Free plan and org plan | Pass. Each request shows `no change`, and the run sends no write or second PR. `--compare` sends no write. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Existing org repos with a second ruleset on the default branch, public and private | v0.3.5 | 2026-12-10 | Org plan | Pass. Both rulesets stay the same. `--reset --dry-run` names only the merge queue and the `Tests` check as removals. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Rerun on a `baseline` ruleset with extra branch patterns | v0.3.5 | 2026-12-10 | Free plan | Pass. With the extra include `refs/heads/release/*` and the exclude `refs/heads/legacy/*`, the ruleset request shows `no change`, and a real run keeps both patterns. `--reset --dry-run` names both patterns as removals. When the patterns do not cover the default branch, the dry run and the real run stop and send no write. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Dry run and `--compare` on the public example after its v0.2.1 setup | v0.3.5 | 2026-12-10 | Free plan | Pass. Each request shows `no change`. The repo state stays the same. | [jeremywhiteford/repo-baseline-example](https://github.com/jeremywhiteford/repo-baseline-example) |
| Release verification in the README | v0.3.5 | 2026-12-10 | None | Pass. `gh release verify` passes, and `npx` starts at the attested commit. For v0.3.2, which has no attestation, the commands stop before `npx` starts. | [Verify the release](README.md#verify-the-release-before-you-run-it) |
| Monorepo end to end: a failed required check blocks the merge, the fixed PR squash merges, the release job passes, a rerun requires the title check, and the next run sends no write | v0.3.5 | 2026-12-11 | Free plan | Pass. The Integration workflow ran the `monorepo` scenario at commit `2acff33`, with the CLI code of v0.3.5. It ran on the GitHub Actions Ubuntu runner with Node 24.22.3. | [Integration run 48713570279](https://github.com/jeremywhiteford/repo-baseline/actions/runs/48713570279) |
| Integration workflow, all scenarios, at the v0.3.5 CLI code | v0.3.5 | 2026-12-11 | Free plan | Pass. It ran on main at commit `747ecc9`, on the GitHub Actions Ubuntu runner. | [Integration run 48715657205](https://github.com/jeremywhiteford/repo-baseline/actions/runs/48715657205) |
| `--merge-queue` on a new ruleset | v0.3.5 | 2026-12-11 | Public org repo | Pass. The `merge_queue` rule matches the dry run: `SQUASH`, `ALLGREEN`, 60, 5, 5, 1, 5. A second run shows `no change`. A dry run without `--merge-queue` keeps the rule. The run used Node 24.23.0. | [Steps to reproduce](#steps-for-an-existing-repo) |
| `--app-check` with the ID of a real app | v0.3.5 | 2026-12-11 | Free plan | Pass. `--app-check 15368:Analyze (actions)` makes the ruleset require the check with `integration_id` 15368, the GitHub Actions app. A second run shows `no change`. | [Steps to reproduce](#steps-for-an-existing-repo) |
| `--keep` | v0.3.5 | 2026-12-11 | Free plan | Pass. `--keep has_projects` leaves Projects as it is, and the run applies the other settings, such as `delete_branch_on_merge`. | [Keep a repo setting](README.md#keep-a-repo-setting) |
| A real run with `--reset` | v0.3.5 | 2026-12-11 | Free plan | Pass. The write removes only the three protections that the dry run names. A second run without `--reset` shows `no change`. The test repo went back to its saved state after the test. | [Remove protections](README.md#remove-protections) |
| First run on an org repo | v0.3.5 | 2026-12-11 | Public org repo | Pass. Each write matches the dry run, and the run opens the baseline PR. A second run shows `no change` and opens no second PR. The run used Node 24.23.0. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Rerun on public and private repos already at the baseline | v0.3.6 | 2026-12-11 | Free plan and org plan | Pass. Each request shows `no change`, and the run sends no write or second PR. `--compare` sends no write. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Existing org repos with a second ruleset on the default branch, public and private | v0.3.6 | 2026-12-11 | Org plan | Pass. Both rulesets stay the same. `--reset --dry-run` names only the merge queue and the `Tests` check as removals. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Dry run and `--compare` on the public example after its v0.2.1 setup | v0.3.6 | 2026-12-11 | Free plan | Pass. Each request shows `no change`. The repo state stays the same. | [jeremywhiteford/repo-baseline-example](https://github.com/jeremywhiteford/repo-baseline-example) |
| Repo that allows rebase merge and not squash merge | v0.3.6 | 2026-12-11 | Free plan | Pass. The dry run and the real run stop and send no write. With `--keep allow_rebase_merge --keep allow_squash_merge`, no merge setting changes, and the ruleset allows only `rebase`. A second run shows `no change`. | [Keep a repo setting](README.md#keep-a-repo-setting) |
| Classic branch protection with a required check | v0.3.6 | 2026-12-11 | Free plan | Pass. The plan names the check in the line `Required by classic branch protection:`. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Repo with a Renovate config | v0.3.6 | 2026-12-11 | Free plan | Pass. The plan leaves out the automated security fixes request and gives the Renovate note. Without the config, the request line shows `enabled: false -> true`. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Custom merge queue parameters on a rerun | v0.3.6 | 2026-12-11 | Public org repo | Pass. With `max_entries_to_merge` set to 2, a rerun with `--merge-queue` shows `no change` for the ruleset. `--reset --merge-queue --dry-run` names `merge_queue.max_entries_to_merge (2 -> 5)`. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Action that GitHub does not own | v0.3.6 | 2026-12-11 | Org plan | Pass. The plan names the cause for each action, for example `(not pinned to a full commit SHA, not owned by GitHub)`. | [Steps to reproduce](#steps-for-an-existing-repo) |
| `--help` and `-h` | v0.3.6 | 2026-12-11 | None | Pass. The command prints the usage and exits with code 0. | [Options](README.md#options) |
| Integration workflow, all scenarios | v0.3.6 | 2026-12-11 | Free plan | Pass. It ran on main at the release commit, on the GitHub Actions Ubuntu runner. | [Integration run 48720782349](https://github.com/jeremywhiteford/repo-baseline/actions/runs/48720782349) |
| Release verification | v0.3.6 | 2026-12-11 | None | Pass. The attestation names the merge commit `11bf8c6`, the release is immutable, and `npx` with `#v0.3.6` shows version 0.3.6. | [Verify the release](README.md#verify-the-release-before-you-run-it) |
| First run on an org repo with a CI workflow, classic branch protection, and a second ruleset | v0.3.7 | 2026-12-11 | Public org repo | Pass. Each write matches the dry run, and the run opens the baseline PR. Classic protection keeps the required `test` check, and the plan names the check. The second ruleset keeps its bypass actor and its rules, and the plan names the ruleset. `--keep has_wiki --keep has_projects` keeps the wiki on. The org does not allow Projects on the repo, so Projects stays off. The run used Node 24.23.0. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Second run with the same `--keep` flags | v0.3.7 | 2026-12-11 | Public org repo | Pass. Each request shows `no change`, and the run opens no second PR. The repo state stays the same. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Runs after the baseline PR merges, with the same `--keep` flags | v0.3.7 | 2026-12-11 | Public org repo | Pass. The next run adds the Conventional Commits check to the `baseline` ruleset, and the write matches the dry run. The run after that shows `no change` for each request. Classic protection and the second ruleset stay the same. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Rerun on public and private repos already at the baseline | v0.3.7 | 2026-12-11 | Free plan and org plan | Pass. Each request shows `no change`, and the run sends no write or second PR. `--compare` sends no write. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Existing org repos with a second ruleset on the default branch, public and private | v0.3.7 | 2026-12-11 | Org plan | Pass. Both rulesets stay the same. `--reset --dry-run` names only the merge queue and the `Tests` check as removals. | [Steps to reproduce](#steps-for-an-existing-repo) |
| Dry run and `--compare` on the public example after its v0.2.1 setup | v0.3.7 | 2026-12-11 | Free plan | Pass. Each request shows `no change`. The repo state stays the same. | [jeremywhiteford/repo-baseline-example](https://github.com/jeremywhiteford/repo-baseline-example) |
| Rerun on a `baseline` ruleset with a bypass actor | v0.3.7 | 2026-12-11 | Free plan | Pass. The plan shows `Kept from the baseline ruleset: enforcement active, bypass actors RepositoryRole 5 (always)`, and the ruleset request shows `no change`. A real run keeps the bypass actor. | [Run it again](README.md#run-it-again) |
| Rerun on a `baseline` ruleset with `disabled` enforcement | v0.3.7 | 2026-12-11 | Free plan | Pass. The dry run and the real run keep `disabled` and the bypass actor, and the ruleset request shows `no change`. | [Run it again](README.md#run-it-again) |
| A real run with `--reset` on a ruleset with a bypass actor and `disabled` enforcement | v0.3.7 | 2026-12-11 | Free plan | Pass. The dry run names `bypass actor RepositoryRole 5 (always)` as a removal and `enforcement (disabled -> active)` as a change. The write matches the dry run. A second run without `--reset` shows `no change`. The test repo went back to its saved state after the test. | [Remove protections](README.md#remove-protections) |
| Integration workflow, all scenarios | v0.3.7 | 2026-12-11 | Free plan | Pass. It ran on main at the release commit, on the GitHub Actions Ubuntu runner. | [Integration run 48853440322](https://github.com/jeremywhiteford/repo-baseline/actions/runs/48853440322) |
| Release verification | v0.3.7 | 2026-12-11 | None | Pass. The attestation names the merge commit `dcb57ee`, the release is immutable, and `npx` with `#v0.3.7` shows version 0.3.7. | [Verify the release](README.md#verify-the-release-before-you-run-it) |
| First run on an established public repo with its own `Conventional Commits` job, a second ruleset that requires 2 checks, and a nightly workflow that force-pushes to another branch | v0.3.8 | 2026-12-11 | Free plan | Pass. The plan gives no push warning and leaves out `conventional-commits.yml`. The ruleset requires the existing check on the first run. Each write matches the dry run. The baseline PR adds 4 files, and 1 `Conventional Commits` check runs on it. The second ruleset and the repo settings stay the same. | [jeremywhiteford/jeremywhiteford PR #11](https://github.com/jeremywhiteford/jeremywhiteford/pull/11) |
| Runs after the baseline PR merges on that repo | v0.3.8 | 2026-12-11 | Free plan | Pass. Two runs show `no change` on each request and open no PR. | [Run it again](README.md#run-it-again) |
| Release verification | v0.3.8 | 2026-12-11 | None | Pass. The attestation names the merge commit `1076abb`, the tag points to the same commit, and `npx` with `#v0.3.8` shows version 0.3.8. | [Verify the release](README.md#verify-the-release-before-you-run-it) |

[matrix]: https://github.com/jeremywhiteford/repo-baseline/issues/104#issuecomment-7604256201

## Limits and workarounds

- A private repo on the Free plan gets no ruleset. GitHub refuses the request with HTTP 403. The command applies the other settings and leaves out Dependabot auto-merge. Run the command again after you upgrade the plan.
- A private repo gets no secret scanning, push protection, or CodeQL without a paid licence. It also gets no private vulnerability reporting and no `SECURITY.md`.
- A ruleset with 2 approvals blocks a solo owner. Nobody can give the second approval, so the baseline PR stays open. Give `--approvals 0` to lower the number, or ask a second person to approve the PR.
- A required check that never reports blocks each PR. Remove the check from the ruleset, or make the workflow report it.
- A merge queue needs a public repo that an organization owns. On other repos, the command keeps the up-to-date rule.
- `gh api orgs/<org>/rulesets` needs the `admin:org` scope, and gives 404 without it. To see each ruleset that applies to the default branch, read `gh api repos/<owner>/<repo>/rules/branches/<branch>`.
- Before v0.3.4, `--reset --dry-run` named a turned-off dismissal restriction as a removal. v0.3.4 fixes it, so use v0.3.4 or later.

## Steps for an existing repo

Use a repo that you own. The steps change nothing until step 4.

1. Save the state before the run: `gh api repos/<owner>/<repo>` and `gh api repos/<owner>/<repo>/rulesets/<id>` for each ruleset.
2. Run the command with `--dry-run`, and read the plan.
3. Run the command with `--compare`. Save the state again, and make sure that it did not change.
4. Run the command two times without `--dry-run`. Save the state again, and compare it with the state from step 1.
5. On a repo with a ruleset, run the command with `--reset --dry-run`, and read each removal that the plan names.

## Check a new release

Do this check after each release, and update the table with the tag, the date, and the result.

1. Run the scenarios in [test/integration/](test/integration/README.md). They cover a fresh repo, a protected repo, a monorepo, a rerun, and an interrupted setup. The scenarios need the repo secret `REPO_BASELINE_INTEGRATION_TOKEN`. Open the **Integration** workflow on the Actions tab, and select **Run workflow**.
2. Do the [steps for an existing repo](#steps-for-an-existing-repo) on a private repo, and on an org repo with a second ruleset. The scenarios in step 1 use public repos only.
3. Do the steps in [Verify the release before you run it](README.md#verify-the-release-before-you-run-it).
