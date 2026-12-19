# Compatibility results

This file lists the repo types that a person ran the CLI on, the release, and the result. Last check: 2026-12-19.

## Results

The table keeps the latest result for each scenario. The [full table at v0.3.12](https://github.com/jeremywhiteford/repo-baseline/blob/v0.3.12/COMPATIBILITY.md#results) has each earlier run.

Unless a row says otherwise, all runs used gh 2.106.1 and Node 26.13.0. The v0.4.1, v1.0.0 and v1.1.0 rows used gh 2.107.0. The two Integration workflow rows ran on Node 24, with the `gh` of the GitHub Actions runner. "Free plan" means a personal account on the GitHub Free plan. "Pro plan" means a personal account on a plan that allows a ruleset on a private repo. "Org plan" means an organization plan that allows a ruleset on a private repo. Unless a row names an established repo, each test repo held synthetic content only.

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
| Established private repo with a title check job under another name | v0.3.9 | 2026-12-11 | Pro plan | Pass after a change to the repo. The repo renamed its job to `Conventional Commits`. |
| Established private repo with a CMS app that commits to the default branch | v0.3.9 | 2026-12-11 | Pro plan | Pass, with the app as a bypass actor. Nobody tested a CMS save. |
| Established private org repo that allows only rebase merge | v0.3.10 | 2026-12-12 | Org plan | Pass. A rerun keeps the up-to-date setting. [Keep rebase merge](docs/what-it-changes.md#keep-rebase-merge) |
| Rerun on public and private repos already at the baseline | v0.3.10 | 2026-12-11 | Free plan and org plan | Pass. Each request shows `no change`. |
| Existing org repos with a second ruleset, public and private | v0.3.10 | 2026-12-11 | Org plan | Pass. Both rulesets stay the same. |
| New private repo on the Pro plan, and a new private org repo with a second ruleset: dry run, compare, real runs before and after the merge of the baseline PR, `--reset --dry-run` | v1.1.0 | 2026-12-19 | Pro plan repo. Org plan repo | Pass. On each repo, the rerun before the merge opens no second PR. After the merge, the plan names the rule and the check that the ruleset write adds. The last run does not ask, and says that the repo matches the baseline. On the org repo, the second ruleset stays, and `--reset --dry-run` names no removal. |
| `--check` with a CI job of the repo | v0.4.1 | 2026-12-17 | Pro plan | Pass. The ruleset requires the check. GitHub blocks the merge of a PR whose check fails. `--reset --dry-run` names the check that it removes. |
| `--strict-checks` before and after the merge of the baseline PR, then a bare rerun and `--reset --dry-run` | v1.1.0 | 2026-12-19 | Pro plan and org plan | Pass. A first run that has no required check gives a note that says to give the option again after the merge of the baseline PR. After the merge, the write turns on the up-to-date setting. A bare rerun keeps the setting. `--reset --dry-run` names the setting that it turns off. |
| Real run in a terminal: answer `n`, answer `y`, no terminal without `--yes`, and `--yes` | v1.1.0 | 2026-12-19 | Pro plan and org plan | Pass. The plan uses colour on the terminal. The answer `n` and a run with no terminal send no write. The answer `y` and `--yes` apply the numbered changes. |
| Integration workflow, all scenarios | v1.1.0 | 2026-12-19 | Free plan | Pass. [Integration run 50523012995](https://github.com/jeremywhiteford/repo-baseline/actions/runs/50523012995) |
| Release verification | v1.1.0 | 2026-12-19 | None | Pass. The attestation and the tag name `10a3283`. [Verify the release](docs/security.md#verify-the-release-before-you-run-it) |

[matrix]: https://github.com/jeremywhiteford/repo-baseline/issues/104#issuecomment-7604256201

## Limits and workarounds

- [Public and private repos](docs/what-it-changes.md#public-and-private-repos) gives the plan limits of a private repo. [Merge queue](docs/what-it-changes.md#merge-queue) gives the limits of a merge queue.
- With no bypass actor, a ruleset that needs 1 or more approvals blocks a solo owner. Give `--approvals 0`, or ask a second person to approve the PR.
- A required check that never reports blocks each PR. Remove the check from the ruleset, or make the workflow report it.
- `gh api orgs/<org>/rulesets` gives 404 without the `admin:org` scope. Read `gh api repos/<owner>/<repo>/rules/branches/<branch>` instead.

## Add a result

The maintainer steps to check a new release and to add its result are in [Check a new release](RELEASING.md#check-a-new-release).
