import { TEMPLATE_PATHS } from '../../src/template.mjs'
import { expectChecksPass, expectMergeBlocked, squashMerge, waitForChecks } from './ci.mjs'
import { BASELINE_RULESET, BASELINE_TITLE, duplicateArtifacts } from './guard.mjs'

const TESTS_CHECK = 'Tests'
const TITLE_CHECK = 'Conventional Commits'
const PLAN_LIMIT = 403
const KEPT_APPROVALS = 2

export const skipError = (reason) => Object.assign(new Error(reason), { skipped: true })

const encode = (text) => Buffer.from(text).toString('base64')

export const MONOREPO_CHECKS = ['API tests', 'Web tests']
export const RELEASE_CHECK = 'Release'
const MONOREPO_ARGS = MONOREPO_CHECKS.flatMap((name) => ['--check', name])
const CHECKOUT = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1'
const BASELINE_BRANCH = 'repo-baseline'
const GREETING_PATH = 'packages/web/greeting.mjs'
const CHECK_TIMEOUT_MS = 15 * 60 * 1000
const CHECK_INTERVAL_MS = 15 * 1000
const SETTLE_TIMEOUT_MS = 2 * 60 * 1000
const SETTLE_INTERVAL_MS = 10 * 1000
const MS_PER_SECOND = 1000
const CHANGES_HEADING = 'Changes:'

const json = (value) => `${JSON.stringify(value, null, 2)}\n`

const workspacePackage = (name) => json({ name: `@fixture/${name}`, version: '0.0.0', private: true, type: 'module', scripts: { test: 'node --test' } })

const testJob = (id, name, workspace) =>
  [`  ${id}:`, `    name: ${name}`, '    runs-on: ubuntu-latest', '    steps:', `      - uses: ${CHECKOUT}`, '        with:', '          persist-credentials: false', `      - run: npm test --workspace packages/${workspace}`].join('\n')

const CI_WORKFLOW = ['name: CI', '', 'on: pull_request', '', 'permissions:', '  contents: read', '', 'jobs:', testJob('api', MONOREPO_CHECKS[0], 'api'), testJob('web', MONOREPO_CHECKS[1], 'web'), ''].join('\n')

const RELEASE_WORKFLOW = [
  'name: Release',
  '',
  'on: push',
  '',
  'permissions:',
  '  contents: read',
  '',
  'jobs:',
  '  release:',
  `    name: ${RELEASE_CHECK}`,
  '    if: github.ref_name == github.event.repository.default_branch',
  '    runs-on: ubuntu-latest',
  '    steps:',
  `      - uses: ${CHECKOUT}`,
  '        with:',
  '          persist-credentials: false',
  '      - run: npm test --workspaces',
  '      - run: npm pack --workspaces --dry-run',
  '',
].join('\n')

const greeting = (broken) => `export const greeting = (name) => \`${broken ? 'Hi' : 'Hello'}, \${name}\`\n`

export function monorepoFiles({ broken }) {
  return [
    ['package.json', json({ name: 'fixture', private: true, workspaces: ['packages/*'], scripts: { test: 'npm test --workspaces' } })],
    ['packages/api/package.json', workspacePackage('api')],
    ['packages/api/sum.mjs', 'export const sum = (left, right) => left + right\n'],
    ['packages/api/test/sum.test.mjs', "import assert from 'node:assert/strict'\nimport { test } from 'node:test'\n\nimport { sum } from '../sum.mjs'\n\ntest('adds two numbers', () => {\n  assert.equal(sum(2, 3), 5)\n})\n"],
    ['packages/web/package.json', workspacePackage('web')],
    [GREETING_PATH, greeting(broken)],
    ['packages/web/test/greeting.test.mjs', "import assert from 'node:assert/strict'\nimport { test } from 'node:test'\n\nimport { greeting } from '../greeting.mjs'\n\ntest('greets a person by name', () => {\n  assert.equal(greeting('Ada'), 'Hello, Ada')\n})\n"],
    ['.github/workflows/ci.yml', CI_WORKFLOW],
    ['.github/workflows/release.yml', RELEASE_WORKFLOW],
  ]
}

const defaultBranch = ({ api, repo }) => api('GET', `repos/${repo}`, undefined, 'Read the default branch').default_branch

const commitFixture = ({ api, repo }, branch, files) => {
  const head = api('GET', `repos/${repo}/git/ref/heads/${branch}`, undefined, 'Read the default branch head').object.sha
  const baseTree = api('GET', `repos/${repo}/git/commits/${head}`, undefined, 'Read the head commit').tree.sha
  const tree = files.map(([path, content]) => ({ path, mode: '100644', type: 'blob', content }))
  const treeSha = api('POST', `repos/${repo}/git/trees`, { base_tree: baseTree, tree }, 'Add the fixture tree').sha
  const commit = api('POST', `repos/${repo}/git/commits`, { message: 'test: add the monorepo fixture', tree: treeSha, parents: [head] }, 'Add the fixture commit').sha
  api('PATCH', `repos/${repo}/git/refs/heads/${branch}`, { sha: commit }, 'Move the default branch to the fixture commit')
}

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
  monorepo: (context) => commitFixture(context, defaultBranch(context), monorepoFiles({ broken: true })),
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

const expectRequiredChecks = ({ ruleset, info }) => {
  const missing = [...MONOREPO_CHECKS, TITLE_CHECK].filter((name) => !checkNames(ruleset).includes(name))
  expect(!missing.length, `The baseline ruleset does not require ${missing.join(', ')}`)
  expect(info.allow_auto_merge === true, 'The repo does not allow auto-merge')
}

const writesOf = (run) => run.requests.filter((request) => request.method !== 'GET')

const expectSuccess = (run) => expect(run.status === 0, `The CLI failed: ${run.stderr.trim()}`)

const singleRun = (context, args = []) => expectSuccess(context.cli(args))

const plansChange = (run) => run.stdout.split('\n').includes(CHANGES_HEADING)

const waitForNoChange = (context, args) => {
  const deadline = context.now() + SETTLE_TIMEOUT_MS
  for (;;) {
    const preview = context.cli([...args, '--dry-run', '--verbose'])
    expectSuccess(preview)
    if (!plansChange(preview)) return
    expect(context.now() < deadline, `A dry run still shows a change ${SETTLE_TIMEOUT_MS / MS_PER_SECOND} seconds after the first run:\n${preview.stdout.trim()}`)
    context.sleep(SETTLE_INTERVAL_MS)
  }
}

const rerun = (context) => {
  singleRun(context)
  waitForNoChange(context, [])
  const second = context.cli([])
  expectSuccess(second)
  const writes = writesOf(second).map(({ method, path }) => `${method} ${path}`)
  expect(!writes.length, `The second run sent writes: ${writes.join(', ')}`)
}

const isSetupWrite = ({ method, path }, repo) => method === 'POST' && (path === `repos/${repo}/pulls` || path === `repos/${repo}/git/refs`)

const waitFor = (context, sha, names) => waitForChecks({ ...context, sha, names, timeoutMs: CHECK_TIMEOUT_MS, intervalMs: CHECK_INTERVAL_MS })

const baselinePull = ({ api, repo }) => {
  const owner = repo.split('/')[0]
  const pulls = api('GET', `repos/${repo}/pulls?head=${owner}%3A${BASELINE_BRANCH}&state=open`, undefined, 'Read the baseline PR') ?? []
  expect(pulls.length === 1, `Expected one open baseline PR, found ${pulls.length}`)
  return pulls[0]
}

const expectWebFails = (runs, sha) => {
  const failed = runs.filter((run) => run.conclusion !== 'success').map((run) => run.name)
  expect(failed.join() === MONOREPO_CHECKS[1], `Expected only ${MONOREPO_CHECKS[1]} to fail on ${sha}, but these failed: ${failed.join(', ') || 'none'}`)
}

const fixFixture = ({ api, repo }) => {
  const current = api('GET', `repos/${repo}/contents/${GREETING_PATH}?ref=${BASELINE_BRANCH}`, undefined, 'Read the broken fixture file')
  const body = { message: 'fix(web): greet with hello', content: encode(greeting(false)), sha: current.sha, branch: BASELINE_BRANCH }
  return api('PUT', `repos/${repo}/contents/${GREETING_PATH}`, body, 'Push the fixture fix to the baseline PR').commit.sha
}

const expectMergedFiles = ({ gh, api, repo }, sha) => {
  const missing = TEMPLATE_PATHS.filter((path) => !gh('GET', `repos/${repo}/contents/${path}?ref=${sha}`).ok)
  expect(!missing.length, `The merge commit ${sha} does not have: ${missing.join(', ')}`)
  const commit = api('GET', `repos/${repo}/commits/${sha}`, undefined, 'Read the merge commit')
  expect(commit.parents.length === 1 && commit.commit.message.startsWith(BASELINE_TITLE), `The merge commit ${sha} is not a squash commit of the baseline PR`)
}

const writeNames = (run) => writesOf(run).map(({ method, path }) => `${method} ${path}`)

export function monorepoFlow(context) {
  singleRun(context, MONOREPO_ARGS)
  const pull = baselinePull(context)
  expectWebFails(waitFor(context, pull.head.sha, MONOREPO_CHECKS), pull.head.sha)
  expectMergeBlocked(context, pull.number, pull.head.sha, MONOREPO_CHECKS[1])
  const fixed = fixFixture(context)
  expectChecksPass(waitFor(context, fixed, MONOREPO_CHECKS), fixed)
  const merged = squashMerge(context, pull.number, fixed)
  expectMergedFiles(context, merged)
  expectChecksPass(waitFor(context, merged, [RELEASE_CHECK]), merged)
  singleRun(context, MONOREPO_ARGS)
  waitForNoChange(context, MONOREPO_ARGS)
  const last = context.cli(MONOREPO_ARGS)
  expectSuccess(last)
  expect(!writeNames(last).length, `The last run sent writes: ${writeNames(last).join(', ')}`)
}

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
  monorepo: { fixture: 'monorepo', flow: monorepoFlow, checks: [expectBaseline, expectRequiredChecks] },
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
