# Compatibility results

This file lists the repo types that a person ran the CLI on, the release, and the result. Last check: 2026-12-12.

## Results

The table keeps the latest result for each scenario. The [full table at v0.3.12](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.12/COMPATIBILITY.md#results) has each earlier run.

Unless a row says otherwise, all runs used gh 2.106.1 and Node 26.13.0. "Free plan" means a personal account on the GitHub Free plan. "Org plan" means an organization plan that allows a ruleset on a private repo. Unless a row names an established repo, each test repo held synthetic content only.

| Scenario | Tag | Date | Plan limits | Result |
|---|---|---|---|---|
| Fresh public repo with a README only | v0.3.3 | 2026-12-10 | Free plan | Pass. [Matrix][matrix] |
| Fresh private repo with a README only | v0.3.3 | 2026-12-10 | Free plan: no ruleset, no secret scanning, no CodeQL | Pass. [Matrix][matrix] |
| Existing protected repo with custom files and a `baseline` ruleset | v0.3.3 | 2026-12-10 | Free plan | Pass. The ruleset and the files stay. [Matrix][matrix] |
| Setup interrupted after the PR and before the ruleset write | v0.3.3 | 2026-12-10 | Free plan | Pass. The error names the steps that remain. The retry opens no second PR. [Matrix][matrix] |
| Monorepo end to end | v0.3.5 | 2026-12-11 | Free plan | Pass. [Integration run 48713570279](https://github.com/jeremywhiteford/repo-baseline/actions/runs/48713570279) |
| Rerun on a `baseline` ruleset with extra branch patterns | v0.3.5 | 2026-12-10 | Free plan | Pass. A rerun keeps both patterns. |
| `--merge-queue` on a new ruleset | v0.3.5 | 2026-12-11 | Public org repo | Pass. The rule matches the dry run. |
| `--app-check` with the ID of a real app | v0.3.5 | 2026-12-11 | Free plan | Pass. The ruleset requires the check with `integration_id` 15368. |
| `--keep` | v0.3.5 | 2026-12-11 | Free plan | Pass. [Keep a repo setting](docs/what-it-changes.md#keep-a-repo-setting) |
| Classic branch protection with a required check | v0.3.6 | 2026-12-11 | Free plan | Pass. The plan names the check. |
| Repo with a Renovate config | v0.3.6 | 2026-12-11 | Free plan | Pass. The plan leaves out Dependabot security updates. |
| Custom merge queue parameters on a rerun | v0.3.6 | 2026-12-11 | Public org repo | Pass. A rerun keeps them. |
| Action that GitHub does not own | v0.3.6 | 2026-12-11 | Org plan | Pass. The plan names the cause for each action. |
| `--help` and `-h` | v0.3.6 | 2026-12-11 | None | Pass. [Options](README.md#options) |
| Org repo with CI, classic protection, and a second ruleset | v0.3.7 | 2026-12-11 | Public org repo | Pass. Each write matches the dry run. The protections stay. |
| Dry run and `--compare` on the public example after its v0.2.1 setup | v0.3.7 | 2026-12-11 | Free plan | Pass. Each request shows `no change`. [Example repo](https://github.com/jeremywhiteford/repo-baseline-example) |
| Rerun on a `baseline` ruleset with a bypass actor or `disabled` enforcement | v0.3.7 | 2026-12-11 | Free plan | Pass. A rerun keeps both. [Run it again](docs/existing-repos.md#run-it-again) |
| A real run with `--reset` on a ruleset with a bypass actor | v0.3.7 | 2026-12-11 | Free plan | Pass. The write matches the dry run. [Remove protections](docs/existing-repos.md#remove-protections) |
| Established public repo with its own `Conventional Commits` job | v0.3.8 | 2026-12-11 | Free plan | Pass. The PR adds no title workflow. [PR #11](https://github.com/jeremywhiteford/jeremywhiteford/pull/11) |
| Established public repo with unpinned actions | v0.3.8 | 2026-12-11 | Free plan | Pass. The plan names each unpinned action. [PR #3](https://github.com/jeremywhiteford/claude-spend-cap/pull/3) |
| Established public repo with no workflows | v0.3.8 | 2026-12-11 | Free plan | Pass. [PR #18](https://github.com/jeremywhiteford/DecapCMS-Webstudio/pull/18) |
| Established private repo with a scheduled job that commits to the default branch | v0.3.8 | 2026-12-11 | Free plan: no ruleset | Pass. The job still commits. |
| Established private pnpm monorepo with its own Prettier config | v0.3.9 | 2026-12-11 | Org plan | Pass. The repo formatter fixed the title script. |
| Established private repo with a title check job under another name | v0.3.9 | 2026-12-11 | Personal plan with private rulesets | Pass, after the repo renamed its job to `Conventional Commits`. |
| Established private repo with a CMS app that commits to the default branch | v0.3.9 | 2026-12-11 | Personal plan with private rulesets | Pass, with the app as a bypass actor. Nobody tested a CMS save. |
| Established private org repo that allows only rebase merge | v0.3.10 | 2026-12-12 | Org plan | Pass. A rerun keeps the up-to-date setting. [Keep rebase merge](docs/what-it-changes.md#keep-rebase-merge) |
| Rerun on public and private repos already at the baseline | v0.3.10 | 2026-12-11 | Free plan and org plan | Pass. Each request shows `no change`. |
| Existing org repos with a second ruleset, public and private | v0.3.10 | 2026-12-11 | Org plan | Pass. Both rulesets stay the same. |
| Integration workflow, all scenarios | v0.3.10 | 2026-12-11 | Free plan | Pass. [Integration run 48934703017](https://github.com/jeremywhiteford/repo-baseline/actions/runs/48934703017) |
| Release verification | v0.3.10 | 2026-12-11 | None | Pass. The attestation and the tag name `f66f217`. [Verify the release](docs/security.md#verify-the-release-before-you-run-it) |
| Release verification | v0.3.9 | 2026-12-11 | None | Pass. The attestation and the tag name `4ca1ac1`. |

[matrix]: https://github.com/jeremywhiteford/repo-baseline/issues/104#issuecomment-7604256201

## Limits and workarounds

- A private repo on the Free plan gets no ruleset, so the command leaves out Dependabot auto-merge. Run the command again after you upgrade the plan.
- A private repo gets no secret scanning, CodeQL, or `SECURITY.md` without a paid licence.
- A ruleset with 2 approvals blocks a solo owner. Give `--approvals 0`, or ask a second person to approve the PR.
- A required check that never reports blocks each PR. Remove the check from the ruleset, or make the workflow report it.
- A merge queue needs a public repo that an organization owns. On other repos, the command keeps the up-to-date rule.
- `gh api orgs/<org>/rulesets` gives 404 without the `admin:org` scope. Read `gh api repos/<owner>/<repo>/rules/branches/<branch>` instead.

## Steps for an existing repo

Use a repo that you own. Steps 1 to 3 change nothing.

1. Save the state: `gh api repos/<owner>/<repo>` and `gh api repos/<owner>/<repo>/rulesets/<id>` for each ruleset.
2. Run the command with `--dry-run`, and read the plan.
3. Run the command with `--compare`. Make sure that the state did not change.
4. Run the command two times without `--dry-run`. Compare the state with the state from step 1.
5. On a repo with a ruleset, run the command with `--reset --dry-run`, and read each removal.

## Check a new release

After each release, add the tag, the date, and the result to the table. Remove the row that the new result replaces.

1. Run the **Integration** workflow from the Actions tab. The [scenarios](test/integration/README.md) need the repo secret `REPO_BASELINE_INTEGRATION_TOKEN`.
2. Do the [steps for an existing repo](#steps-for-an-existing-repo) on a private repo and on an org repo with a second ruleset.
3. Do the steps in [Verify the release before you run it](docs/security.md#verify-the-release-before-you-run-it).
