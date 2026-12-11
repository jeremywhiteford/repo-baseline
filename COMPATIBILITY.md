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
| `--merge-queue` on a new ruleset | none | none | Needs a public org repo | Not tested | |
| `--app-check` with the ID of a real app | none | none | None | Not tested | |
| `--keep` | none | none | None | Not tested | |
| A real run with `--reset` | none | none | None | Not tested. Only `--reset --dry-run` ran. | |
| First run on an existing org repo | none | none | Org plan | Not tested. The org repos were already at the baseline. | |

[matrix]: https://github.com/jeremywhiteford/repo-baseline/issues/104#issuecomment-7604256201

## Limits and workarounds

- A private repo on the Free plan gets no ruleset. GitHub refuses the request with HTTP 403. The command applies the other settings and leaves out Dependabot auto-merge. Run the command again after you upgrade the plan.
- A private repo gets no secret scanning, push protection, or CodeQL without a paid licence. It also gets no private vulnerability reporting and no `SECURITY.md`.
- A ruleset with 2 approvals blocks a solo owner. Nobody can give the second approval, so the baseline PR stays open. Give `--approvals 0` to lower the number, or ask a second person to approve the PR.
- A required check that never reports blocks each PR. Remove the check from the ruleset, or make the workflow report it.
- A merge queue needs a public repo that an organization owns. On other repos, the command keeps the up-to-date rule.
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
