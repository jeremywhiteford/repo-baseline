import { BASELINE_RULESET, BASELINE_TITLE, duplicateArtifacts } from './guard.mjs'

const TESTS_CHECK = 'Tests'
const PLAN_LIMIT = 403
const KEPT_APPROVALS = 2

export const skipError = (reason) => Object.assign(new Error(reason), { skipped: true })

const encode = (text) => Buffer.from(text).toString('base64')

const putFile = ({ api, repo }, [path, text]) => api('PUT', `repos/${repo}/contents/${path}`, { message: `test: add ${path}`, content: encode(text) }, `Add the fixture file ${path}`)

const MONOREPO_FILES = [
  ['package.json', `${JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'] }, null, 2)}\n`],
  ['packages/api/package.json', `${JSON.stringify({ name: '@fixture/api', version: '0.0.0' }, null, 2)}\n`],
  ['packages/web/package.json', `${JSON.stringify({ name: '@fixture/web', version: '0.0.0' }, null, 2)}\n`],
  ['.github/workflows/ci.yml', 'name: CI\n\non: pull_request\n\npermissions:\n  contents: read\n\njobs:\n  tests:\n    name: Tests\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n'],
]

const PROTECTED_RULESET = {
  name: BASELINE_RULESET,
  target: 'branch',
  enforcement: 'active',
  conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
  rules: [
    { type: 'pull_request', parameters: { required_approving_review_count: KEPT_APPROVALS, dismiss_stale_reviews_on_push: true, require_code_owner_review: false, require_last_push_approval: false, required_review_thread_resolution: false } },
    { type: 'required_signatures' },
    { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: true, required_status_checks: [{ context: TESTS_CHECK }] } },
  ],
}

const addProtection = ({ gh, repo }) => {
  const result = gh('POST', `repos/${repo}/rulesets`, PROTECTED_RULESET)
  if (result.status === PLAN_LIMIT) throw skipError(`the owner plan does not allow a ruleset on the target (HTTP ${result.status})`)
  if (!result.ok) throw new Error(`Add the fixture ruleset failed with HTTP ${result.status}: ${result.message}`)
}

const FIXTURES = {
  fresh: () => {},
  protected: addProtection,
  monorepo: (context) => MONOREPO_FILES.forEach((file) => putFile(context, file)),
}

const ruleOf = (ruleset, type) => ruleset.rules?.find((rule) => rule.type === type)

const checkNames = (ruleset) => (ruleOf(ruleset, 'required_status_checks')?.parameters.required_status_checks ?? []).map((check) => check.context)

const fail = (reason) => {
  throw new Error(reason)
}

const expect = (condition, reason) => condition || fail(reason)

export function readState({ api, repo }) {
  const owner = repo.split('/')[0]
  const rulesets = api('GET', `repos/${repo}/rulesets`, undefined, 'Read the rulesets') ?? []
  const baseline = rulesets.find((ruleset) => ruleset.name === BASELINE_RULESET)
  const ruleset = baseline ? api('GET', `repos/${repo}/rulesets/${baseline.id}`, undefined, 'Read the baseline ruleset') : null
  const pulls = (api('GET', `repos/${repo}/pulls?state=all&head=${owner}%3Arepo-baseline`, undefined, 'Read the pull requests') ?? []).filter((pull) => pull.title === BASELINE_TITLE)
  const info = api('GET', `repos/${repo}`, undefined, 'Read the repo settings')
  return { rulesets, ruleset, pulls, info }
}

const expectBaseline = (state) => {
  const duplicates = duplicateArtifacts(state)
  expect(!duplicates.length, `Duplicate setup artifacts: ${duplicates.join(', ')}`)
  expect(state.ruleset, 'The target has no baseline ruleset')
  expect(state.pulls.length === 1, `Expected one baseline PR, found ${state.pulls.length}`)
  expect(state.info.allow_merge_commit === false && state.info.delete_branch_on_merge === true, 'The repo merge settings do not match the baseline')
}

const expectKeptProtection = ({ ruleset }) => {
  expect(ruleOf(ruleset, 'pull_request')?.parameters.required_approving_review_count === KEPT_APPROVALS, `The baseline ruleset lost the ${KEPT_APPROVALS} approvals`)
  expect(ruleOf(ruleset, 'pull_request')?.parameters.dismiss_stale_reviews_on_push === true, 'The baseline ruleset lost dismiss_stale_reviews_on_push')
  expect(ruleOf(ruleset, 'required_signatures'), 'The baseline ruleset lost the signed commits rule')
  expect(checkNames(ruleset).includes(TESTS_CHECK), `The baseline ruleset lost the ${TESTS_CHECK} check`)
}

const expectRequiredCheck = ({ ruleset, info }) => {
  expect(checkNames(ruleset).includes(TESTS_CHECK), `The baseline ruleset does not require ${TESTS_CHECK}`)
  expect(info.allow_auto_merge === true, 'The repo does not allow auto-merge')
}

const writesOf = (run) => run.requests.filter((request) => request.method !== 'GET')

const expectSuccess = (run) => expect(run.status === 0, `The CLI failed: ${run.stderr.trim()}`)

const singleRun = (context, args = []) => expectSuccess(context.cli(args))

const rerun = (context) => {
  singleRun(context)
  const second = context.cli([])
  expectSuccess(second)
  const writes = writesOf(second).map(({ method, path }) => `${method} ${path}`)
  expect(!writes.length, `The second run sent writes: ${writes.join(', ')}`)
}

const isSetupWrite = ({ method, path }, repo) => method === 'POST' && (path === `repos/${repo}/pulls` || path === `repos/${repo}/git/refs`)

const partialFailure = (context) => {
  const failing = `POST repos/${context.repo}/rulesets`
  const first = context.cli([], { inject: failing })
  expect(first.status !== 0 && first.stderr.includes(`Not applied: ${failing}`), `The first run did not stop at ${failing}`)
  const second = context.cli([])
  expectSuccess(second)
  expect(!writesOf(second).some((request) => isSetupWrite(request, context.repo)), 'The retry opened a second baseline branch or PR')
}

export const SCENARIOS = {
  fresh: { fixture: 'fresh', flow: singleRun, checks: [expectBaseline] },
  protected: { fixture: 'protected', flow: singleRun, checks: [expectBaseline, expectKeptProtection] },
  monorepo: { fixture: 'monorepo', flow: (context) => singleRun(context, ['--check', TESTS_CHECK]), checks: [expectBaseline, expectRequiredCheck] },
  rerun: { fixture: 'protected', flow: rerun, checks: [expectBaseline, expectKeptProtection] },
  'partial-failure': { fixture: 'fresh', flow: partialFailure, checks: [expectBaseline] },
}

export function runScenario(name, context) {
  const scenario = SCENARIOS[name]
  FIXTURES[scenario.fixture](context)
  scenario.flow(context)
  const state = readState(context)
  scenario.checks.forEach((check) => check(state))
}
