import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'

import { GITHUB_ACTIONS_APP_ID, KEEPABLE_SETTINGS, TITLE_CHECK, rulesetBody } from '../src/settings.mjs'
import { TEMPLATE_PATHS, readTemplateFiles } from '../src/template.mjs'
import { USAGE, parseArgs } from '../src/args.mjs'
import { run } from '../src/run.mjs'
import { errorMessage } from '../src/gh.mjs'
import { rulesetLines } from '../src/report.mjs'
import { absentRoutes, approving, fakeGh, writesOf } from './fake-gh.mjs'

const REPO = 'octo/app'
const BASE = `repos/${REPO}`
const SHA = 'a'.repeat(40)

const encode = (text) => Buffer.from(text).toString('base64')

const baseRoutes = () => ({
  ...absentRoutes(),
  [`GET ${BASE}`]: { default_branch: 'main', visibility: 'public', permissions: { admin: true } },
  ['GET user']: { login: 'octocat' },
  [`GET ${BASE}/git/ref/heads/main`]: { object: { sha: 'head-sha' } },
  [`GET ${BASE}/git/commits/head-sha`]: { tree: { sha: 'tree-sha' } },
  [`GET ${BASE}/rulesets`]: [],
  [`GET ${BASE}/automated-security-fixes`]: { enabled: false, paused: false },
  [`POST ${BASE}/git/trees`]: { sha: 'new-tree' },
  [`POST ${BASE}/git/commits`]: { sha: 'new-commit' },
  [`POST ${BASE}/git/refs`]: { ref: 'refs/heads/repo-baseline' },
  [`POST ${BASE}/pulls`]: { html_url: 'https://github.com/octo/app/pull/1' },
  ...writeRoutes(),
})

const writeRoutes = () => ({
  [`PATCH ${BASE}`]: {},
  [`PUT ${BASE}/vulnerability-alerts`]: {},
  [`PUT ${BASE}/automated-security-fixes`]: {},
  [`PUT ${BASE}/private-vulnerability-reporting`]: {},
  [`PATCH ${BASE}/code-scanning/default-setup`]: {},
  [`PUT ${BASE}/actions/permissions`]: {},
  [`PUT ${BASE}/actions/permissions/selected-actions`]: {},
  [`PUT ${BASE}/actions/permissions/workflow`]: {},
  [`POST ${BASE}/rulesets`]: {},
  [`PUT ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: {},
})

test('the fake gh fails a write that has no route', () => {
  const { gh } = fakeGh({})
  assert.throws(() => gh('PUT', `${BASE}/unknown`, {}), /no route for PUT repos\/octo\/app\/unknown/)
})

test('the fake gh fails a read that has no route', () => {
  const { gh } = fakeGh({})
  assert.throws(() => gh('GET', `${BASE}/unknown`), /no route for GET repos\/octo\/app\/unknown/)
})

test('the fake gh answers a null route with HTTP 404', () => {
  const { gh } = fakeGh({ [`POST ${BASE}/pulls`]: null })
  assert.deepEqual(gh('POST', `${BASE}/pulls`, {}), { ok: false, status: 404, data: null })
})

const runWith = (routes, argv = [REPO]) => {
  const { gh, calls } = fakeGh(routes)
  const lines = []
  run(argv, { gh, ...approving, log: (line) => lines.push(line) })
  return { calls, lines, writes: calls.filter((call) => call.method !== 'GET') }
}

test('parses the repo, repeated checks and the dry-run flag', () => {
  assert.deepEqual(parseArgs([REPO, '--check', 'Tests', '--check', 'Lint', '--dry-run']), {
    repo: REPO,
    checks: [
      { context: 'Tests', appId: GITHUB_ACTIONS_APP_ID },
      { context: 'Lint', appId: GITHUB_ACTIONS_APP_ID },
    ],
    dryRun: true,
    approvals: undefined,
    mergeQueue: false,
    reset: false,
    keep: [],
    compare: false,
    yes: false,
    verbose: false,
    strictChecks: false,
  })
})

test('parses the strict checks flag', () => {
  assert.equal(parseArgs([REPO, '--strict-checks']).strictChecks, true)
})

test('parses the merge queue flag', () => {
  assert.equal(parseArgs([REPO, '--merge-queue']).mergeQueue, true)
})

test('parses the number of approvals', () => {
  assert.equal(parseArgs([REPO, '--approvals', '2']).approvals, 2)
})

test('rejects an approval count that is not a whole number from 0 to 10', () => {
  for (const value of ['11', '-1', '1.5', 'two', undefined]) {
    const argv = value === undefined ? [REPO, '--approvals'] : [REPO, '--approvals', value]
    assert.throws(() => parseArgs(argv), /--approvals needs a whole number from 0 to 10/, String(value))
  }
})

test('rejects a missing repo, a bad repo name and a check with no name', () => {
  for (const argv of [[], ['app'], [REPO, '--check'], [REPO, '--unknown']]) {
    assert.throws(() => parseArgs(argv), /Usage/, argv.join(' '))
  }
})

test('names an unknown short option and does not read it as the repo', () => {
  assert.throws(() => parseArgs([REPO, '-v']), /^Error: Unknown option: -v\n/)
})

test('stops with a clear error when the repo has no commits', () => {
  const routes = { ...baseRoutes(), [`GET ${BASE}/git/ref/heads/main`]: null }
  assert.throws(() => runWith(routes), /has no commits/)
})

const withoutRepo = () => ({ ...baseRoutes(), [`GET ${BASE}`]: null })

test('names the gh account in use when it cannot find the repo', () => {
  assert.throws(() => runWith(withoutRepo()), /^Error: Cannot find octo\/app as the gh account octocat\. Check the name, or log in to gh with an account that can see the repo\.$/)
})

test('asks to check the name and the gh login when it cannot find the repo or the gh account', () => {
  assert.throws(() => runWith({ ...withoutRepo(), ['GET user']: null }), /^Error: Cannot find octo\/app\. Check the name and your gh login\.$/)
})

const userReadFails = (method, path) => method === 'GET' && path === 'user'

test('asks to check the name and the gh login when it cannot find the repo and GitHub refuses the gh account read', () => {
  const { gh } = failingOn(withoutRepo(), userReadFails, { status: 403, message: 'Resource not accessible by integration' })
  assert.throws(() => run([REPO, '--dry-run'], { gh, ...approving, log: () => {} }), /^Error: Cannot find octo\/app\. Check the name and your gh login\.$/)
})

test('names no gh account when it has no admin access and GitHub refuses the gh account read', () => {
  const { gh } = failingOn(withoutAdmin(), userReadFails, { status: 403, message: 'Resource not accessible by integration' })
  assert.throws(() => run([REPO, '--dry-run'], { gh, ...approving, log: () => {} }), /^Error: The gh account in use has no admin access to octo\/app\./)
})

const withoutAdmin = () => ({ ...baseRoutes(), [`GET ${BASE}`]: { default_branch: 'main', visibility: 'public', permissions: { admin: false } } })

test('stops before any change when the gh account has no admin access', () => {
  const { gh, calls } = fakeGh(withoutAdmin())
  assert.throws(() => run([REPO], { gh, ...approving, log: () => {} }))
  assert.deepEqual(calls.filter((call) => call.method !== 'GET'), [])
})

test('names the gh account in use when it has no admin access', () => {
  assert.throws(() => runWith(withoutAdmin()), /The gh account octocat has no admin access to octo\/app/)
})

test('a dry run also stops when the gh account has no admin access', () => {
  assert.throws(() => runWith(withoutAdmin(), [REPO, '--dry-run']), /no admin access/)
})

const failingOn = (routes, match, failure) => {
  const { gh, calls } = fakeGh(routes)
  const failing = (method, path, body) => (match(method, path, body) ? { ok: false, data: null, ...failure } : gh(method, path, body))
  return { gh: failing, calls }
}

test('shows the no-commits message when GitHub says the repo is empty', () => {
  const { gh } = failingOn(baseRoutes(), (method, path) => path === `${BASE}/git/ref/heads/main`, { status: 409, message: 'Git Repository is empty.' })
  assert.throws(() => run([REPO, '--dry-run'], { gh, ...approving, log: () => {} }), /has no commits/)
})

const failsWith500 = (path) => failingOn(baseRoutes(), (method, requestPath) => method === 'GET' && requestPath === path, { status: 500, message: 'Server Error' })

const runFailing = ({ gh }) => run([REPO, '--dry-run'], { gh, ...approving, log: () => {} })

test('stops and names the request when a read fails with a status other than 404', () => {
  assert.throws(() => runFailing(failsWith500(BASE)), /^Error: GET repos\/octo\/app failed with HTTP 500: Server Error$/)
})

test('stops and names the request when the default branch read fails with a status other than 404 or 409', () => {
  assert.throws(() => runFailing(failsWith500(`${BASE}/git/ref/heads/main`)), /^Error: GET repos\/octo\/app\/git\/ref\/heads\/main failed with HTTP 500: Server Error$/)
})

test('stops and names the request when the classic branch protection read fails with a status other than 403 or 404', () => {
  assert.throws(() => runFailing(failsWith500(`${BASE}/branches/main/protection`)), /^Error: GET repos\/octo\/app\/branches\/main\/protection failed with HTTP 500: Server Error$/)
})

const privateRoutes = () => ({ ...baseRoutes(), [`GET ${BASE}`]: { default_branch: 'main', visibility: 'private', permissions: { admin: true } } })

const rulesetsForbidden = (routes) =>
  failingOn(routes, (method, path) => method === 'GET' && path === `${BASE}/rulesets`, { status: 403, message: 'Upgrade to GitHub Pro or make this repository public to enable this feature.' })

const runWithoutRulesets = (argv = [REPO]) => {
  const { gh, calls } = rulesetsForbidden(privateRoutes())
  const lines = []
  run(argv, { gh, ...approving, log: (line) => lines.push(line) })
  return { lines, writes: calls.filter((call) => call.method !== 'GET') }
}

test('applies the settings but no ruleset when the plan of a private repo has no rulesets', () => {
  const { writes } = runWithoutRulesets()
  assert.ok(writes.some((call) => call.path === `${BASE}/actions/permissions/workflow`))
  assert.equal(writes.some((call) => call.path.startsWith(`${BASE}/rulesets`)), false)
})

test('leaves out the auto-merge workflow when the repo cannot have a ruleset', () => {
  const tree = runWithoutRulesets().writes.find((call) => call.path === `${BASE}/git/trees`)
  const paths = tree.body.tree.map((entry) => entry.path)
  assert.equal(paths.includes('.github/workflows/dependabot-auto-merge.yml'), false)
  assert.ok(paths.includes('.github/workflows/conventional-commits.yml'))
})

const addedGuide = (writes) => writes.find((call) => call.path === `${BASE}/git/trees`).body.tree.find((entry) => entry.path === 'CONTRIBUTING.md').content

test('the contributing guide describes the branch rules when the repo gets a ruleset', () => {
  assert.match(addedGuide(runWith(baseRoutes()).writes), /Direct pushes, force pushes, and branch deletion are blocked/)
})

test('the contributing guide claims no branch protection when the repo cannot have a ruleset', () => {
  assert.doesNotMatch(addedGuide(runWithoutRulesets().writes), /blocked|accepts changes only through a PR|must resolve all review conversations/)
})

test('does not send the auto-merge setting when the repo cannot have a ruleset', () => {
  const patches = runWithoutRulesets().writes.filter((call) => call.method === 'PATCH' && call.path === BASE)
  assert.ok(patches.length)
  assert.equal(patches.some((call) => 'allow_auto_merge' in call.body), false)
})

const treePaths = (writes) => writes.find((call) => call.path === `${BASE}/git/trees`).body.tree.map((entry) => entry.path)

test('adds SECURITY.md to a public repo', () => {
  assert.ok(treePaths(runWith(baseRoutes()).writes).includes('SECURITY.md'))
})

test('leaves out SECURITY.md on a private repo, because private vulnerability reporting stays off there', () => {
  assert.equal(treePaths(runWith(privateRoutes()).writes).includes('SECURITY.md'), false)
})

test('warns that the default branch has no ruleset and tells the user how to add one', () => {
  const { lines } = runWithoutRulesets([REPO, '--dry-run'])
  assert.ok(lines.some((line) => /no ruleset/.test(line) && /GitHub Pro, Team, or Enterprise/.test(line) && /run again/.test(line)))
})

test('does not tell the user to merge the baseline PR to require the title check when no ruleset is possible', () => {
  const { lines } = runWithoutRulesets([REPO, '--dry-run'])
  assert.equal(lines.some((line) => line.includes('Merge the baseline PR')), false)
})

test('lists the added files in the body of the baseline PR', () => {
  const pull = runWithoutRulesets().writes.find((call) => call.path === `${BASE}/pulls`)
  assert.ok(pull.body.body.includes('.github/workflows/conventional-commits.yml'))
  assert.equal(pull.body.body.includes('dependabot-auto-merge.yml'), false)
})

test('keeps the GitHub error for a forbidden ruleset read on a public repo', () => {
  const { gh } = rulesetsForbidden(baseRoutes())
  assert.throws(() => run([REPO], { gh, ...approving, log: () => {} }), /HTTP 403: Upgrade to GitHub Pro/)
})

const rulesetsForbiddenOther = () =>
  failingOn(privateRoutes(), (method, path) => method === 'GET' && path === `${BASE}/rulesets`, { status: 403, message: 'Resource not accessible by personal access token' })

test('keeps the GitHub error for a forbidden ruleset read on a private repo when the error is not about the plan', () => {
  const { gh } = rulesetsForbiddenOther()
  assert.throws(() => run([REPO, '--dry-run'], { gh, ...approving, log: () => {} }), /GET repos\/octo\/app\/rulesets failed with HTTP 403: Resource not accessible by personal access token/)
})

test('stops before any change when a forbidden ruleset read on a private repo is not about the plan', () => {
  const { gh, calls } = rulesetsForbiddenOther()
  assert.throws(() => run([REPO], { gh, ...approving, log: () => {} }))
  assert.deepEqual(calls.filter((call) => call.method !== 'GET'), [])
})

test('tells the user to add the workflow scope when GitHub refuses the workflow files', () => {
  const { gh, calls } = failingOn(baseRoutes(), (method, path) => method === 'POST' && path === `${BASE}/git/trees`, { status: 404, message: 'Not Found' })
  assert.throws(() => run([REPO], { gh, ...approving, log: () => {} }), /gh auth refresh -s workflow/)
  assert.equal(calls.some((call) => call.path === `${BASE}/rulesets` && call.method === 'POST'), false)
})

const RELEASE_BRANCH = 'release#1'
const ENCODED_RELEASE = 'release%231'

const releaseBranchRoutes = () => ({
  ...baseRoutes(),
  ...absentRoutes(RELEASE_BRANCH),
  [`GET ${BASE}`]: { default_branch: RELEASE_BRANCH, visibility: 'public', permissions: { admin: true } },
  [`GET ${BASE}/git/ref/heads/${ENCODED_RELEASE}`]: { object: { sha: 'head-sha' } },
  [`GET ${BASE}/git/ref/heads/repo-baseline`]: { object: { sha: 'old-commit' } },
  [`GET ${BASE}/pulls?head=octo%3Arepo-baseline&state=open`]: [],
  [`GET ${BASE}/compare/${ENCODED_RELEASE}...repo-baseline`]: null,
})

const releaseBranchPaths = () => runWith(releaseBranchRoutes(), [REPO, '--dry-run']).calls.map((call) => call.path)

test('encodes a default branch named release#1 in each request path', () => {
  assert.deepEqual(releaseBranchPaths().filter((path) => path.includes('#')), [])
})

test('reads a template file on a default branch named release#1 with an encoded ref', () => {
  assert.ok(releaseBranchPaths().includes(`${BASE}/contents/.github/workflows/conventional-commits.yml?ref=${ENCODED_RELEASE}`))
})

test('compares the baseline branch with a default branch named release#1 through an encoded path', () => {
  assert.ok(releaseBranchPaths().includes(`${BASE}/compare/${ENCODED_RELEASE}...repo-baseline`))
})

test('a dry run reads the repo but changes nothing', () => {
  const { writes, lines } = runWith(baseRoutes(), [REPO, '--dry-run', '--verbose'])
  assert.deepEqual(writes, [])
  assert.ok(lines.some((line) => line.includes('PUT repos/octo/app/vulnerability-alerts')))
})

test('opens one PR that adds each safe missing template file', () => {
  const { writes, lines } = runWith(baseRoutes())
  const tree = writes.find((call) => call.path === `${BASE}/git/trees`)
  assert.deepEqual(tree.body.tree.map((entry) => entry.path), TEMPLATE_PATHS.filter((path) => path !== AUTO_MERGE_WORKFLOW))
  assert.equal(tree.body.base_tree, 'tree-sha')
  assert.ok(writes.some((call) => call.path === `${BASE}/git/refs` && call.body.ref === 'refs/heads/repo-baseline'))
  assert.ok(lines.some((line) => line.includes('https://github.com/octo/app/pull/1')))
})

test('opens no PR when the repo already has every template file', () => {
  const routes = baseRoutes()
  for (const path of TEMPLATE_PATHS) routes[`GET ${BASE}/contents/${path}?ref=main`] = { content: encode('') }
  const { writes } = runWith(routes)
  assert.equal(writes.some((call) => call.path === `${BASE}/pulls`), false)
})

const OTHER_ACCEPTED_PATHS = [
  ['CONTRIBUTING.md', '.github/CONTRIBUTING.md'],
  ['CONTRIBUTING.md', 'docs/CONTRIBUTING.md'],
  ['SECURITY.md', '.github/SECURITY.md'],
  ['SECURITY.md', 'docs/SECURITY.md'],
  ['.github/pull_request_template.md', '.github/PULL_REQUEST_TEMPLATE.md'],
  ['.github/pull_request_template.md', 'pull_request_template.md'],
  ['.github/pull_request_template.md', 'PULL_REQUEST_TEMPLATE.md'],
  ['.github/pull_request_template.md', 'docs/pull_request_template.md'],
  ['.github/pull_request_template.md', 'docs/PULL_REQUEST_TEMPLATE.md'],
  ['.github/dependabot.yml', '.github/dependabot.yaml'],
]

test('does not add a template file that the repo has at another path that GitHub accepts', () => {
  const added = OTHER_ACCEPTED_PATHS.filter(([template, path]) => treePaths(runWith({ ...baseRoutes(), [`GET ${BASE}/contents/${path}?ref=main`]: { content: encode('') } }).writes).includes(template))
  assert.deepEqual(added, [])
})

test('creates the baseline ruleset when the repo has none', () => {
  const { writes } = runWith(baseRoutes())
  assert.ok(writes.some((call) => call.method === 'POST' && call.path === `${BASE}/rulesets`))
})

test('updates the existing baseline ruleset in place', () => {
  const routes = { ...baseRoutes(), [`GET ${BASE}/rulesets`]: [listedRuleset(7, 'baseline')], [`GET ${BASE}/rulesets/7`]: null }
  const { writes } = runWith(routes)
  assert.ok(writes.some((call) => call.method === 'PUT' && call.path === `${BASE}/rulesets/7`))
})

const listedRuleset = (id, name, overrides = {}) => ({ id, name, target: 'branch', source_type: 'Repository', enforcement: 'active', ...overrides })

const FULL_PAGE = Array.from({ length: 30 }, (_, index) => listedRuleset(100 + index, `org rule ${index}`, { enforcement: 'disabled' }))

const withSecondPage = (secondPage, extra = {}) => ({ ...baseRoutes(), [`GET ${BASE}/rulesets`]: FULL_PAGE, [`GET ${BASE}/rulesets?page=2`]: secondPage, ...extra })

test('finds the baseline ruleset on the second page of the rulesets list', () => {
  const { writes } = runWith(withSecondPage([listedRuleset(7, 'baseline')], { [`GET ${BASE}/rulesets/7`]: null }))
  assert.ok(writes.some((call) => call.method === 'PUT' && call.path === `${BASE}/rulesets/7`))
  assert.equal(writes.some((call) => call.method === 'POST' && call.path === `${BASE}/rulesets`), false)
})

test('names another active ruleset on the second page of the rulesets list', () => {
  const routes = withSecondPage([listedRuleset(9, 'main protection')], { [`GET ${BASE}/rulesets/9`]: { target: 'branch', enforcement: 'active', conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } } } })
  const lines = runWith(routes, [REPO, '--dry-run']).lines
  assert.ok(lines.some((line) => line.includes('main protection')))
})

const rulesetDetail = (include, exclude = []) => ({ target: 'branch', enforcement: 'active', conditions: { ref_name: { include, exclude } } })

const withOtherRuleset = (listed, detail) => ({
  ...baseRoutes(),
  [`GET ${BASE}/rulesets`]: [listedRuleset(7, 'baseline'), listed],
  [`GET ${BASE}/rulesets/7`]: null,
  [`GET ${BASE}/rulesets/${listed.id}`]: detail,
})

const otherRulesetLines = (routes) => runWith(routes, [REPO, '--dry-run']).lines.filter((line) => line.includes('main protection'))

test('names another active ruleset that targets the default branch', () => {
  const lines = otherRulesetLines(withOtherRuleset(listedRuleset(9, 'main protection'), rulesetDetail(['~DEFAULT_BRANCH'])))
  assert.ok(lines.some((line) => /together with baseline/.test(line)))
})

test('names another active ruleset that targets the default branch by name or for all branches', () => {
  for (const include of [['refs/heads/main'], ['~ALL']]) {
    const lines = otherRulesetLines(withOtherRuleset(listedRuleset(9, 'main protection'), rulesetDetail(include)))
    assert.equal(lines.length, 1, include.join())
  }
})

test('does not name another ruleset that excludes the default branch or targets another branch', () => {
  for (const detail of [rulesetDetail(['refs/heads/release']), rulesetDetail(['~ALL'], ['refs/heads/main'])]) {
    assert.deepEqual(otherRulesetLines(withOtherRuleset(listedRuleset(9, 'main protection'), detail)), [])
  }
})

test('names another active ruleset whose wildcard pattern matches the default branch', () => {
  const lines = otherRulesetLines(withOtherRuleset(listedRuleset(9, 'main protection'), rulesetDetail(['refs/heads/*'])))
  assert.equal(lines.length, 1)
})

test('does not name another ruleset whose wildcard exclude pattern matches the default branch', () => {
  const detail = rulesetDetail(['~ALL'], ['refs/heads/ma*'])
  assert.deepEqual(otherRulesetLines(withOtherRuleset(listedRuleset(9, 'main protection'), detail)), [])
})

test('does not read the detail of an inactive ruleset', () => {
  const routes = withOtherRuleset(listedRuleset(9, 'main protection', { enforcement: 'disabled' }), rulesetDetail(['~DEFAULT_BRANCH']))
  const { calls, lines } = runWith(routes, [REPO, '--dry-run'])
  assert.equal(calls.some((call) => call.path === `${BASE}/rulesets/9` && call.method === 'GET'), false)
  assert.equal(lines.some((line) => line.includes('main protection')), false)
})

test('keeps action permissions and names the actions that block the lock', () => {
  const routes = {
    ...baseRoutes(),
    [`GET ${BASE}/contents/.github/workflows?ref=main`]: [{ name: 'ci.yml', path: '.github/workflows/ci.yml' }],
    [`GET ${BASE}/contents/.github/workflows/ci.yml?ref=main`]: { content: encode('- uses: actions/checkout@v4\n') },
  }
  const { writes, lines } = runWith(routes)
  assert.equal(writes.some((call) => call.path === `${BASE}/actions/permissions`), false)
  assert.ok(lines.some((line) => line.includes('actions/checkout@v4')))
})

test('names each action that blocks the lock once when two workflows use it', () => {
  const routes = {
    ...baseRoutes(),
    [`GET ${BASE}/contents/.github/workflows?ref=main`]: [
      { name: 'ci.yml', path: '.github/workflows/ci.yml' },
      { name: 'release.yml', path: '.github/workflows/release.yml' },
    ],
    [`GET ${BASE}/contents/.github/workflows/ci.yml?ref=main`]: { content: encode('- uses: actions/checkout@v4\n- uses: actions/checkout@v4\n') },
    [`GET ${BASE}/contents/.github/workflows/release.yml?ref=main`]: { content: encode('- uses: actions/checkout@v4\n') },
  }
  const line = runWith(routes).lines.find((text) => text.startsWith('Action permissions not changed'))
  assert.equal(line.split('actions/checkout@v4').length - 1, 1)
})

test('locks action permissions when every workflow action is pinned and GitHub-owned', () => {
  const routes = {
    ...baseRoutes(),
    [`GET ${BASE}/contents/.github/workflows?ref=main`]: [{ name: 'ci.yml', path: '.github/workflows/ci.yml' }],
    [`GET ${BASE}/contents/.github/workflows/ci.yml?ref=main`]: { content: encode(`- uses: actions/checkout@${SHA}\n`) },
  }
  const { writes } = runWith(routes)
  assert.ok(writes.some((call) => call.path === `${BASE}/actions/permissions`))
})

test('stops and names the request when GitHub rejects a change', () => {
  const { gh } = fakeGh(baseRoutes())
  const failing = (method, path, body) =>
    path.endsWith('automated-security-fixes') ? { ok: false, status: 403, data: null } : gh(method, path, body)
  assert.throws(() => run([REPO], { gh: failing, ...approving, log: () => {} }), /automated-security-fixes.*403/)
})

const pullRequest = (overrides = {}) => ({
  html_url: 'https://github.com/octo/app/pull/1',
  title: 'ci: add the repo baseline',
  base: { ref: 'main' },
  head: { ref: 'repo-baseline' },
  ...overrides,
})

const withBaselineBranch = (openPulls) => ({
  ...baseRoutes(),
  [`GET ${BASE}/git/ref/heads/repo-baseline`]: { object: { sha: 'old-commit' } },
  [`GET ${BASE}/pulls?head=octo%3Arepo-baseline&state=open`]: openPulls,
  [`GET ${BASE}/compare/main...repo-baseline`]: null,
})

test('keeps the open baseline PR and still applies the settings on a second run', () => {
  const routes = withBaselineBranch([pullRequest()])
  const { writes, lines } = runWith(routes)
  assert.equal(writes.some((call) => call.path.startsWith(`${BASE}/git/`)), false)
  assert.ok(writes.some((call) => call.path === `${BASE}/vulnerability-alerts`))
  assert.ok(lines.some((line) => line.includes('already open') && line.includes('pull/1')))
})

test('tells the user to rename a baseline branch with no baseline PR and still applies the settings', () => {
  const { writes, lines } = runWith(withBaselineBranch([]))
  assert.equal(writes.some((call) => call.path.startsWith(`${BASE}/git/`)), false)
  assert.ok(writes.some((call) => call.path === `${BASE}/vulnerability-alerts`))
  assert.ok(lines.some((line) => line.includes('Rename the branch repo-baseline on GitHub, then run again')))
})

const claimsPendingBaseline = (lines) => lines.some((line) => line.includes('already open'))

const recommendsDeletion = (lines) => lines.some((line) => /delete the branch/i.test(line))

test('reuses an open baseline PR that targets the default branch', () => {
  const { lines } = runWith(withBaselineBranch([pullRequest()]), [REPO, '--dry-run'])
  assert.ok(claimsPendingBaseline(lines))
})

test('does not treat an open PR from the branch to another base as the baseline PR', () => {
  const { lines } = runWith(withBaselineBranch([pullRequest({ base: { ref: 'develop' } })]), [REPO, '--dry-run'])
  assert.equal(claimsPendingBaseline(lines), false)
})

const RETITLED_PULL = pullRequest({ title: 'chore: add the baseline files', html_url: 'https://github.com/octo/app/pull/9' })

test('stops before any write when an open PR from the baseline branch to the default branch has another title', () => {
  const { gh, calls } = fakeGh(withBaselineBranch([RETITLED_PULL]))
  assert.throws(() => run([REPO], { gh, ...approving, log: () => {} }), /https:\/\/github\.com\/octo\/app\/pull\/9/)
  assert.deepEqual(writesOf(calls), [])
})

test('a dry run names the open PR from the baseline branch that has another title', () => {
  assert.throws(() => runWith(withBaselineBranch([RETITLED_PULL]), [REPO, '--dry-run']), /pull\/9 .*chore: add the baseline files.*ci: add the repo baseline/)
})

test('does not tell the user to delete an unrelated branch with the baseline name', () => {
  const { lines } = runWith(withBaselineBranch([]), [REPO, '--dry-run'])
  assert.equal(recommendsDeletion(lines), false)
})

test('shows the GitHub message when a request fails', () => {
  const { gh } = fakeGh(baseRoutes())
  const failing = (method, path, body) =>
    path.endsWith('vulnerability-alerts') ? { ok: false, status: 403, data: null, message: 'Resource not accessible' } : gh(method, path, body)
  assert.throws(() => run([REPO], { gh: failing, ...approving, log: () => {} }), /403: Resource not accessible/)
})

test('tells the user to run the command again when a setting fails part way', () => {
  const { gh } = fakeGh(baseRoutes())
  const failing = (method, path, body) =>
    path.endsWith('automated-security-fixes') ? { ok: false, status: 500, data: null } : gh(method, path, body)
  assert.throws(() => run([REPO], { gh: failing, ...approving, log: () => {} }), /Run the command again to finish/)
})

const isAutoMerge = (call) => call.method === 'PATCH' && call.path === BASE && call.body.allow_auto_merge === true
const isRulesetWrite = (call) => call.method === 'POST' && call.path === `${BASE}/rulesets`

const failingRuleset = (routes = baseRoutes()) => failingOn(routes, (method, path) => isRulesetWrite({ method, path }), { status: 500, message: 'Server Error' })

const captureError = (action) => {
  try {
    action()
  } catch (error) {
    return error
  }
  return null
}

test('turns on auto-merge after the ruleset on a fresh install with a required check', () => {
  const { writes } = runWith(baseRoutes(), [REPO, '--check', 'Tests'])
  const autoMerge = writes.findIndex(isAutoMerge)
  assert.ok(autoMerge > writes.findIndex(isRulesetWrite), JSON.stringify(writes.map((call) => `${call.method} ${call.path}`)))
})

test('leaves auto-merge off when the ruleset request fails', () => {
  const { gh, calls } = failingRuleset()
  assert.throws(() => run([REPO, '--check', 'Tests'], { gh, ...approving, log: () => {} }), /HTTP 500/)
  assert.equal(calls.some(isAutoMerge), false)
})

test('names the steps that succeeded and the steps that remain when a request fails', () => {
  const { gh } = failingRuleset()
  const error = captureError(() => run([REPO, '--check', 'Tests'], { gh, ...approving, log: () => {} }))
  assert.match(error.message, new RegExp(`Applied: [^\\n]*PUT ${BASE}/vulnerability-alerts`))
  assert.match(error.message, new RegExp(`Not applied: POST ${BASE}/rulesets, [^\\n]*PATCH ${BASE} \\(allow_auto_merge\\)`))
})

const PULL_WRITES = [`POST ${BASE}/git/trees`, `POST ${BASE}/git/commits`, `POST ${BASE}/git/refs`, `POST ${BASE}/pulls`]

const failingPullWrite = (failed) => failingOn(baseRoutes(), (method, path) => `${method} ${path}` === failed, { status: 500, message: 'Server Error' })

for (const [index, failed] of PULL_WRITES.entries()) {
  test(`names the steps that remain when the baseline PR write ${failed} fails`, () => {
    const { gh } = failingPullWrite(failed)
    const error = captureError(() => run([REPO], { gh, ...approving, log: () => {} }))
    const applied = PULL_WRITES.slice(0, index).join(', ') || 'none'
    assert.match(error.message, new RegExp(`Applied: ${applied.replaceAll('/', '\\/')}\\.\\n`))
    assert.match(error.message, new RegExp(`Not applied: ${PULL_WRITES.slice(index).join(', ')}, PATCH ${BASE} \\([^\\n]*POST ${BASE}/rulesets, [^\\n]*\\.\\n`))
  })
}

const openPullsPath = (head) => `${BASE}/pulls?head=octo%3A${head}&state=open`

const blobSha = (content) => createHash('sha1').update(`blob ${Buffer.byteLength(content)}\0`).update(content).digest('hex')

const comparison = (routes, sha) => {
  const commit = routes[`GET ${BASE}/git/commits/${sha}`]
  const files = routes[`GET ${BASE}/git/trees/${commit.tree.sha}`].tree.map(({ path, content }) => ({ filename: path, status: 'added', sha: blobSha(content) }))
  return { ahead_by: 1, commits: [{ commit: { message: commit.message } }], files }
}

const STATE_AFTER_WRITE = {
  [`POST ${BASE}/git/trees`]: (routes, { body }, data) => ({ [`GET ${BASE}/git/trees/${data.sha}`]: { tree: body.tree } }),
  [`POST ${BASE}/git/commits`]: (routes, { body }, data) => ({ [`GET ${BASE}/git/commits/${data.sha}`]: { message: body.message, tree: { sha: body.tree } } }),
  [`POST ${BASE}/git/refs`]: (routes, { body }) => ({
    [`GET ${BASE}/git/ref/heads/${body.ref.replace('refs/heads/', '')}`]: { object: { sha: body.sha } },
    [`GET ${BASE}/compare/main...${body.ref.replace('refs/heads/', '')}`]: comparison(routes, body.sha),
    [`GET ${openPullsPath(body.ref.replace('refs/heads/', ''))}`]: [],
  }),
  [`POST ${BASE}/pulls`]: (routes, { body }, data) => ({ [`GET ${openPullsPath(body.head)}`]: [{ html_url: data.html_url, title: body.title, base: { ref: body.base }, head: { ref: body.head } }] }),
  [`PATCH ${BASE}`]: (routes, { body }) => ({ [`GET ${BASE}`]: { ...routes[`GET ${BASE}`], ...body } }),
}

const afterWrites = (routes, writes) =>
  writes.reduce((state, call) => {
    const key = `${call.method} ${call.path}`
    return { ...state, ...(STATE_AFTER_WRITE[key]?.(state, call, state[key]) ?? {}) }
  }, routes)

const isPullWrite = (call) => call.path.startsWith(`${BASE}/git/`) || call.path === `${BASE}/pulls`

const stateAfterFailedPull = () => {
  const { gh, calls } = failingPullWrite(`POST ${BASE}/pulls`)
  assert.throws(() => run([REPO], { gh, ...approving, log: () => {} }))
  return afterWrites(baseRoutes(), writesOf(calls))
}

test('a rerun after a failed pull request write opens the baseline PR from the branch that the first run made', () => {
  const { writes } = runWith(stateAfterFailedPull())
  assert.deepEqual(writes.filter(isPullWrite).map((call) => `${call.method} ${call.path}`), [`POST ${BASE}/pulls`])
})

test('a rerun after a failed pull request write logs the baseline PR that it opens', () => {
  const { lines } = runWith(stateAfterFailedPull())
  assert.ok(lines.includes('Opened https://github.com/octo/app/pull/1'))
})

test('a dry run after a failed pull request write shows that it opens the baseline PR from the branch', () => {
  const { lines } = runWith(stateAfterFailedPull(), [REPO, '--dry-run', '--verbose'])
  assert.ok(lines.some((line) => line.startsWith('Open the baseline PR from the branch repo-baseline: ')))
})

const COMPARE_PATH = `GET ${BASE}/compare/main...repo-baseline`

const withChangedComparison = (change) => {
  const routes = stateAfterFailedPull()
  return { ...routes, [COMPARE_PATH]: change(routes[COMPARE_PATH]) }
}

const BRANCH_CHANGES = {
  'adds a file with other content': (compared) => ({ ...compared, files: compared.files.map((file, index) => (index === 0 ? { ...file, sha: 'b'.repeat(40) } : file)) }),
  'adds one more file': (compared) => ({ ...compared, files: [...compared.files, { filename: 'run.sh', status: 'added', sha: 'c'.repeat(40) }] }),
  'has one more commit': (compared) => ({ ...compared, ahead_by: 2, commits: [...compared.commits, { commit: { message: 'ci: add the repo baseline' } }] }),
}

for (const [name, change] of Object.entries(BRANCH_CHANGES)) {
  test(`tells the user to rename a baseline branch that ${name} than the command planned`, () => {
    const { writes, lines } = runWith(withChangedComparison(change))
    assert.equal(writes.some(isPullWrite), false)
    assert.ok(lines.some((line) => line.includes('Rename the branch repo-baseline on GitHub, then run again')))
  })
}

test('still tells the user to rename a baseline branch whose head commit the command did not make', () => {
  const { writes, lines } = runWith(withChangedComparison((compared) => ({ ...compared, commits: [{ commit: { message: 'feat: add a page' } }] })))
  assert.equal(writes.some(isPullWrite), false)
  assert.ok(lines.some((line) => line.includes('Rename the branch repo-baseline on GitHub, then run again')))
})

test('keeps the workflow scope hint and names the steps that remain when GitHub refuses the baseline files', () => {
  const { gh } = failingOn(baseRoutes(), (method, path) => method === 'POST' && path === `${BASE}/git/trees`, { status: 404, message: 'Not Found' })
  const error = captureError(() => run([REPO], { gh, ...approving, log: () => {} }))
  assert.match(error.message, /gh auth refresh -s workflow/)
  assert.match(error.message, new RegExp(`Not applied: POST ${BASE}/git/trees, `))
})

test('a retry after a failed ruleset request opens no second baseline PR and turns on auto-merge', () => {
  const { gh, calls } = failingRuleset()
  assert.throws(() => run([REPO, '--check', 'Tests'], { gh, ...approving, log: () => {} }))
  const { writes } = runWith(afterWrites(baseRoutes(), writesOf(calls)), [REPO, '--check', 'Tests'])
  assert.equal(writes.some((call) => call.path === `${BASE}/pulls`), false)
  assert.ok(writes.findIndex(isAutoMerge) > writes.findIndex(isRulesetWrite))
})

test('sends the baseline ruleset write before the Actions and security writes, and auto-merge after the Actions writes', () => {
  const { writes } = runWith(baseRoutes(), [REPO, '--check', 'Tests'])
  assert.deepEqual(writes.map((call) => `${call.method} ${call.path}`), [
    ...PULL_WRITES,
    `PATCH ${BASE}`,
    `PUT ${BASE}/vulnerability-alerts`,
    `PUT ${BASE}/automated-security-fixes`,
    `POST ${BASE}/rulesets`,
    `PUT ${BASE}/actions/permissions/workflow`,
    `PUT ${BASE}/actions/permissions`,
    `PUT ${BASE}/actions/permissions/selected-actions`,
    `PATCH ${BASE}`,
    `PATCH ${BASE}`,
    `PUT ${BASE}/private-vulnerability-reporting`,
    `PATCH ${BASE}/code-scanning/default-setup`,
  ])
})

test('a failed CodeQL write leaves the baseline ruleset and auto-merge applied', () => {
  const { gh } = failingOn(baseRoutes(), (method, path) => method === 'PATCH' && path === `${BASE}/code-scanning/default-setup`, { status: 403, message: 'Forbidden' })
  const error = captureError(() => run([REPO, '--check', 'Tests'], { gh, ...approving, log: () => {} }))
  assert.match(error.message, new RegExp(`Applied: [^\\n]*POST ${BASE}/rulesets, [^\\n]*PATCH ${BASE} \\(allow_auto_merge\\)`))
})

const ACTIONS_LOCK = `${BASE}/actions/permissions`
const SELECTED_ACTIONS = `${BASE}/actions/permissions/selected-actions`
const ACTIONS_POLICY_FAILURE = { status: 409, message: 'Conflict' }

const actionsPolicyOn = (lockPath, routes = baseRoutes()) => failingOn(routes, (method, path) => method === 'PUT' && path === lockPath, ACTIONS_POLICY_FAILURE)

const runUnderActionsPolicy = (lockPath, routes) => {
  const { gh, calls } = actionsPolicyOn(lockPath, routes)
  const lines = []
  run([REPO], { gh, ...approving, log: (line) => lines.push(line) })
  return { lines, writes: writesOf(calls) }
}

const namesActionsPolicy = (lines) => lines.some((line) => /organization or enterprise policy controls the Actions permissions/.test(line))

test('finishes the run when GitHub answers 409 to the Actions permissions write', () => {
  const { lines } = runUnderActionsPolicy(ACTIONS_LOCK)
  assert.match(lines.at(-1), /^Applied \d+ of \d+ changes to octo\/app\./)
})

test('the last line of a run under an Actions policy names the skipped action lock', () => {
  const { gh } = actionsPolicyOn(ACTIONS_LOCK)
  const lines = []
  run([REPO, '--yes'], { gh, log: (line) => lines.push(line) })
  const asked = runAsking(baseRoutes(), [REPO], { answer: 'n' }).questions[0]
  const total = Number(/these (\d+) changes/.exec(asked)[1])
  assert.equal(lines.at(-1), `Applied ${total - 2} of ${total} changes to ${REPO}. The command skipped the 2 action lock writes, because an organization or enterprise policy controls the Actions permissions.`)
})

test('skips the selected actions write when GitHub answers 409 to the Actions permissions write', () => {
  const { writes } = runUnderActionsPolicy(ACTIONS_LOCK)
  assert.equal(writes.some((call) => call.path === SELECTED_ACTIONS), false)
})

test('sends the writes after the Actions lock when GitHub answers 409 to the Actions permissions write', () => {
  const { writes } = runUnderActionsPolicy(ACTIONS_LOCK)
  assert.ok(writes.some((call) => call.path === `${BASE}/code-scanning/default-setup`))
})

test('names the org or enterprise policy when GitHub answers 409 to an Actions lock write', () => {
  for (const lockPath of [ACTIONS_LOCK, SELECTED_ACTIONS]) {
    assert.ok(namesActionsPolicy(runUnderActionsPolicy(lockPath).lines), lockPath)
  }
})

test('does not name a skipped Actions lock write as applied when a later write fails', () => {
  const { gh } = failingOn(baseRoutes(), (method, path) => method === 'PUT' && (path === ACTIONS_LOCK || path === `${BASE}/private-vulnerability-reporting`), ACTIONS_POLICY_FAILURE)
  const error = captureError(() => run([REPO], { gh, ...approving, log: () => {} }))
  assert.doesNotMatch(error.message, new RegExp(`Applied: [^\\n]*PUT ${ACTIONS_LOCK}[,.]`))
})

test('still stops when GitHub answers 409 to a write other than an Actions lock write', () => {
  const { gh } = failingOn(baseRoutes(), (method, path) => method === 'PUT' && path === `${BASE}/actions/permissions/workflow`, ACTIONS_POLICY_FAILURE)
  assert.throws(() => run([REPO], { gh, ...approving, log: () => {} }), /HTTP 409/)
})

const archivedRoutes = () => ({ ...baseRoutes(), [`GET ${BASE}`]: { default_branch: 'main', visibility: 'public', archived: true, permissions: { admin: true } } })

test('a real run on an archived repo stops before any write', () => {
  const { gh, calls } = fakeGh(archivedRoutes())
  assert.throws(() => run([REPO], { gh, ...approving, log: () => {} }), /octo\/app is archived/)
  assert.deepEqual(writesOf(calls), [])
})

test('a dry run on an archived repo stops with the same message', () => {
  assert.throws(() => runWith(archivedRoutes(), [REPO, '--dry-run']), /octo\/app is archived/)
})

test('a rerun after a failed pull request write stops before any write when the user changed the PR title', () => {
  const routes = { ...stateAfterFailedPull(), [`GET ${openPullsPath('repo-baseline')}`]: [RETITLED_PULL] }
  const { gh, calls } = fakeGh(routes)
  assert.throws(() => run([REPO], { gh, ...approving, log: () => {} }), /pull\/9/)
  assert.deepEqual(writesOf(calls), [])
})

test('rejects a second repo argument', () => {
  assert.throws(() => parseArgs([REPO, 'octo/other']), /one repo/)
})

test('rejects an option in the place of a check name', () => {
  assert.throws(() => parseArgs([REPO, '--check', '--dry-run']), /--check needs a check name/)
})

const TITLE_WORKFLOW = '.github/workflows/conventional-commits.yml'

const withTitleWorkflow = (jobs) => ({
  ...baseRoutes(),
  [`GET ${BASE}/contents/${TITLE_WORKFLOW}?ref=main`]: { content: encode(`name: Conventional Commits\njobs:\n${jobs}`) },
})

const requiredChecks = (writes) => {
  const ruleset = writes.find((call) => call.path === `${BASE}/rulesets`)
  const rule = ruleset.body.rules.find((entry) => entry.type === 'required_status_checks')
  return rule ? rule.parameters.required_status_checks.map((check) => check.context) : []
}

test('requires the title check when a job on the default branch reports it', () => {
  const { writes } = runWith(withTitleWorkflow('  title:\n    name: Conventional Commits\n'), [REPO, '--check', 'Tests'])
  assert.deepEqual(requiredChecks(writes), ['Conventional Commits', 'Tests'])
})

test('waits for the baseline PR before it requires the title check', () => {
  const { writes, lines } = runWith(baseRoutes(), [REPO, '--check', 'Tests'])
  assert.deepEqual(requiredChecks(writes), ['Tests'])
  assert.ok(lines.some((line) => line.includes('Merge the baseline PR, then run again')))
})

test('sends no status check rule when no check is required', () => {
  const { writes } = runWith(baseRoutes())
  assert.deepEqual(requiredChecks(writes), [])
})

const ACTIONS_OFF = { enabled: false }

const withActionsOff = (routes) => ({ ...routes, [`GET ${BASE}/actions/permissions`]: ACTIONS_OFF })

test('does not require the title check when GitHub Actions is off on the repo', () => {
  const { writes } = runWith(withActionsOff(withTitleWorkflow(TITLE_JOB)))
  assert.deepEqual(requiredChecks(writes), [])
})

test('keeps a check that the user gives with --check when GitHub Actions is off', () => {
  const { writes } = runWith(withActionsOff(withTitleWorkflow(TITLE_JOB)), [REPO, '--check', 'Tests'])
  assert.deepEqual(requiredChecks(writes), ['Tests'])
})

test('a dry run warns that the workflows do not run when GitHub Actions is off', () => {
  const { lines } = runWith(withActionsOff(baseRoutes()), [REPO, '--dry-run'])
  const warning = lines.find((line) => line.startsWith('GitHub Actions is off'))
  assert.ok(warning, lines.join('\n'))
  assert.equal(headingOf(lines, /^GitHub Actions is off/), 'Warnings:')
})

test('does not send the action lock writes when GitHub Actions is off', () => {
  const { writes } = runWith(withActionsOff(baseRoutes()))
  assert.deepEqual(writes.filter((call) => call.path === `${BASE}/actions/permissions` || call.path === `${BASE}/actions/permissions/selected-actions`), [])
})

test('does not tell the user to merge the baseline PR for auto-merge when GitHub Actions is off', () => {
  const { lines } = runWith(withActionsOff(baseRoutes()), [REPO, '--dry-run'])
  assert.equal(lines.some((line) => line.startsWith('The command does not turn on auto-merge yet')), false)
})

test('does not tell the user to merge the baseline PR for the title check when GitHub Actions is off', () => {
  const { lines } = runWith(withActionsOff(baseRoutes()), [REPO, '--dry-run'])
  assert.equal(lines.some((line) => line.includes(`The ${TITLE_CHECK} check is not required yet`)), false)
})

test('a bare first run on a fresh repo tells the user to merge the baseline PR and run again', () => {
  const { lines } = runWith(baseRoutes())
  assert.ok(lines.includes(`The ${TITLE_CHECK} check is not required yet. Merge the baseline PR, then run again.`))
})

test('does not require the title check when the existing workflow has no job with that name', () => {
  const { writes, lines } = runWith(withTitleWorkflow('  lint:\n    runs-on: ubuntu-latest\n'))
  assert.deepEqual(requiredChecks(writes), [])
  assert.ok(lines.some((line) => line.includes('has no job named Conventional Commits')))
})

const TITLE_JOB = '  title:\n    name: Conventional Commits\n'
const AUTO_MERGE_WORKFLOW = '.github/workflows/dependabot-auto-merge.yml'
const DEFER_NOTE = /does not turn on auto-merge yet, because the baseline ruleset requires no check/
const LEFT_OUT_NOTE = new RegExp(`leaves out ${AUTO_MERGE_WORKFLOW}, because the repo already allows auto-merge and the baseline ruleset requires no check`)
const UNGATED_NOTE = new RegExp(`${AUTO_MERGE_WORKFLOW} can merge Dependabot PRs with no required check`)
const failingAutoMerge = (routes) => failingOn(routes, (method, path, body) => isAutoMerge({ method, path, body: body ?? {} }), { status: 500, message: 'Server Error' })

const allowingAutoMerge = (routes) => ({ ...routes, [`GET ${BASE}`]: { ...routes[`GET ${BASE}`], allow_auto_merge: true } })
const disallowingAutoMerge = (routes) => ({ ...routes, [`GET ${BASE}`]: { ...routes[`GET ${BASE}`], allow_auto_merge: false } })

const withOnlyMissing = (routes, missing) => ({
  ...routes,
  ...Object.fromEntries(TEMPLATE_PATHS.filter((path) => path !== missing).map((path) => [`GET ${BASE}/contents/${path}?ref=main`, routes[`GET ${BASE}/contents/${path}?ref=main`] ?? { content: encode('x') }])),
})

test('defers auto-merge when the ruleset requires no check', () => {
  const { writes } = runWith(baseRoutes())
  assert.equal(writes.some(isAutoMerge), false)
})

test('leaves the auto-merge workflow out when no active protection requires a check', () => {
  assert.equal(treePaths(runWith(baseRoutes()).writes).includes(AUTO_MERGE_WORKFLOW), false)
})

test('a dry run explains the next step when it defers auto-merge', () => {
  const { lines } = runWith(baseRoutes(), [REPO, '--dry-run'])
  assert.ok(lines.some((line) => DEFER_NOTE.test(line)), lines.join('\n'))
})

test('keeps the baseline PR mergeable while it defers auto-merge', () => {
  const { writes } = runWith(baseRoutes())
  const ruleset = writes.find(isRulesetWrite).body
  assert.equal(ruleset.rules.find((rule) => rule.type === 'pull_request').parameters.required_approving_review_count, 0)
  assert.deepEqual(requiredChecks(writes), [])
})

test('turns on auto-merge after the ruleset on the follow-up run that requires the title check', () => {
  const { writes, lines } = runWith(withTitleWorkflow(TITLE_JOB))
  assert.deepEqual(requiredChecks(writes), [TITLE_CHECK])
  assert.ok(writes.findIndex(isAutoMerge) > writes.findIndex(isRulesetWrite))
  assert.equal(lines.some((line) => DEFER_NOTE.test(line)), false)
})

test('names auto-merge as not applied when it fails on the follow-up run', () => {
  const { gh } = failingAutoMerge(withTitleWorkflow(TITLE_JOB))
  const error = captureError(() => run([REPO], { gh, ...approving, log: () => {} }))
  assert.match(error.message, new RegExp(`Applied: [^\\n]*POST ${BASE}/rulesets`))
  assert.match(error.message, new RegExp(`Not applied: PATCH ${BASE} \\(allow_auto_merge\\)`))
})

test('a retry after a failed auto-merge request turns on auto-merge', () => {
  const { gh } = failingAutoMerge(withTitleWorkflow(TITLE_JOB))
  assert.throws(() => run([REPO], { gh, ...approving, log: () => {} }))
  assert.ok(runWith(withTitleWorkflow(TITLE_JOB)).writes.some(isAutoMerge))
})

test('leaves the auto-merge workflow out of the baseline PR when the repo already allows auto-merge and no check is required', () => {
  const { writes } = runWith(allowingAutoMerge(baseRoutes()))
  assert.equal(treePaths(writes).includes(AUTO_MERGE_WORKFLOW), false)
  assert.ok(treePaths(writes).includes(TITLE_WORKFLOW))
})

test('a dry run names the left-out auto-merge workflow and says why', () => {
  const { lines } = runWith(allowingAutoMerge(baseRoutes()), [REPO, '--dry-run'])
  assert.ok(lines.some((line) => LEFT_OUT_NOTE.test(line)), lines.join('\n'))
  assert.equal(lines.some((line) => DEFER_NOTE.test(line)), false)
})

test('adds the left-out auto-merge workflow in a new PR once a check is required', () => {
  const routes = withOnlyMissing(allowingAutoMerge(withTitleWorkflow(TITLE_JOB)), AUTO_MERGE_WORKFLOW)
  const { writes } = runWith(routes)
  assert.deepEqual(treePaths(writes), [AUTO_MERGE_WORKFLOW])
  assert.equal(writes.filter((call) => call.path === `${BASE}/pulls`).length, 1)
})

test('opens no second PR for the auto-merge workflow while the baseline PR is open', () => {
  const titleWorkflow = `GET ${BASE}/contents/${TITLE_WORKFLOW}?ref=main`
  const routes = withOnlyMissing(allowingAutoMerge({ ...withBaselineBranch([pullRequest()]), [titleWorkflow]: withTitleWorkflow(TITLE_JOB)[titleWorkflow] }), AUTO_MERGE_WORKFLOW)
  const { writes } = runWith(routes)
  assert.equal(writes.some((call) => call.path === `${BASE}/pulls`), false)
})

test('warns when the installed auto-merge workflow can merge Dependabot PRs with no required check', () => {
  const routes = withOnlyMissing(allowingAutoMerge(baseRoutes()), 'none')
  const { lines } = runWith(routes, [REPO, '--dry-run'])
  assert.ok(lines.some((line) => UNGATED_NOTE.test(line)), lines.join('\n'))
})

test('a real run stops before any write when the installed auto-merge workflow has no required check', () => {
  const { gh, calls } = fakeGh(withOnlyMissing(allowingAutoMerge(baseRoutes()), 'none'))
  assert.throws(() => run([REPO], { gh, ...approving, log: () => {} }), UNGATED_NOTE)
  assert.deepEqual(calls.filter((call) => call.method !== 'GET'), [])
})

const CLASSIC_PROTECTION = `${BASE}/branches/main/protection`
const CLASSIC_LINE = 'Required by classic branch protection: CI from any app, Lint from app 9876'
const CLASSIC_FORBIDDEN_NOTE = 'The command cannot read the classic branch protection of main, so the plan does not count its required checks.'

const withClassicProtection = (routes, protection) => ({ ...routes, [`GET ${CLASSIC_PROTECTION}`]: protection })

const classicChecks = () => ({
  required_status_checks: {
    strict: true,
    contexts: ['CI', 'Lint'],
    checks: [
      { context: 'CI', app_id: null },
      { context: 'Lint', app_id: 9876 },
    ],
  },
})

const classicWithoutChecks = () => ({ enforce_admins: { enabled: true } })

const classicForbidden = (routes) =>
  failingOn(routes, (method, path) => method === 'GET' && path === CLASSIC_PROTECTION, { status: 403, message: 'Resource not accessible by integration' })

test('turns on auto-merge when classic branch protection requires a check', () => {
  const { writes } = runWith(withClassicProtection(baseRoutes(), classicChecks()))
  assert.ok(writes.some(isAutoMerge))
})

test('keeps the auto-merge workflow in the baseline PR when classic branch protection requires a check', () => {
  const { writes, lines } = runWith(allowingAutoMerge(withClassicProtection(baseRoutes(), classicChecks())))
  assert.ok(treePaths(writes).includes(AUTO_MERGE_WORKFLOW))
  assert.equal(lines.some((line) => LEFT_OUT_NOTE.test(line)), false)
})

test('a dry run shows the checks that classic branch protection requires', () => {
  const { lines } = runWith(withClassicProtection(baseRoutes(), classicChecks()), [REPO, '--dry-run'])
  assert.ok(lines.includes(CLASSIC_LINE), lines.join('\n'))
  assert.equal(lines.some((line) => DEFER_NOTE.test(line)), false)
})

test('does not write classic branch protection or copy its checks into the ruleset', () => {
  const { writes } = runWith(withClassicProtection(baseRoutes(), classicChecks()))
  assert.equal(writes.some((call) => call.path.startsWith(`${BASE}/branches/`)), false)
  assert.deepEqual(requiredChecks(writes), [])
})

test('defers auto-merge when classic branch protection requires no check', () => {
  const { writes, lines } = runWith(withClassicProtection(baseRoutes(), classicWithoutChecks()))
  assert.equal(writes.some(isAutoMerge), false)
  assert.ok(lines.some((line) => DEFER_NOTE.test(line)), lines.join('\n'))
  assert.equal(lines.some((line) => line.startsWith('Required by classic branch protection')), false)
})

test('reads classic branch protection and defers auto-merge when the default branch has none', () => {
  const { calls, writes, lines } = runWith(baseRoutes())
  assert.ok(calls.some((call) => call.method === 'GET' && call.path === CLASSIC_PROTECTION))
  assert.equal(writes.some(isAutoMerge), false)
  assert.equal(lines.some((line) => line.startsWith('Required by classic branch protection')), false)
})

test('continues and shows a note when GitHub refuses to show classic branch protection', () => {
  const { gh, calls } = classicForbidden(baseRoutes())
  const lines = []
  run([REPO], { gh, ...approving, log: (line) => lines.push(line) })
  assert.ok(lines.includes(CLASSIC_FORBIDDEN_NOTE), lines.join('\n'))
  assert.ok(calls.some(isRulesetWrite))
})

test('gives only the rename warning when the title workflow is missing', () => {
  const { lines } = runWith(withBaselineBranch([]))
  assert.equal(lines.some((line) => line.includes('Merge the baseline PR')), false)
})

test('a dry run shows the rename warning', () => {
  const { lines } = runWith(withBaselineBranch([]), [REPO, '--dry-run'])
  assert.ok(lines.some((line) => line.includes('Rename the branch repo-baseline on GitHub, then run again')))
})

const withWorkflow = (text, extra = {}) => ({
  ...baseRoutes(),
  ...extra,
  [`GET ${BASE}/contents/.github/workflows?ref=main`]: [{ name: 'ci.yml', path: '.github/workflows/ci.yml' }],
  [`GET ${BASE}/contents/.github/workflows/ci.yml?ref=main`]: { content: encode(text) },
})

const locksActions = (writes) => writes.some((call) => call.path === `${BASE}/actions/permissions`)

const localAction = (path, text) => ({ [`GET ${BASE}/contents/${path}/action.yml?ref=main`]: { content: encode(text) } })

test('keeps action permissions when a local action calls an unpinned action', () => {
  const routes = withWorkflow('- uses: ./.github/actions/setup\n', localAction('.github/actions/setup', '- uses: third/party@v1\n'))
  const { writes, lines } = runWith(routes)
  assert.equal(locksActions(writes), false)
  assert.ok(lines.some((line) => line.includes('third/party@v1')))
})

test('reads a local action from action.yaml when it has no action.yml', () => {
  const routes = withWorkflow('- uses: ./tools/setup\n', {
    [`GET ${BASE}/contents/tools/setup/action.yml?ref=main`]: null,
    [`GET ${BASE}/contents/tools/setup/action.yaml?ref=main`]: { content: encode('- uses: third/party@v1\n') },
  })
  const { lines } = runWith(routes)
  assert.ok(lines.some((line) => line.includes('third/party@v1')))
})

test('locks action permissions when each local action uses only pinned GitHub actions', () => {
  const routes = withWorkflow('- uses: ./.github/actions/setup\n', localAction('.github/actions/setup', `- uses: actions/checkout@${SHA}\n`))
  assert.equal(locksActions(runWith(routes).writes), true)
})

test('keeps action permissions and names a local action that does not exist', () => {
  const gone = { [`GET ${BASE}/contents/.github/actions/gone/action.yml?ref=main`]: null, [`GET ${BASE}/contents/.github/actions/gone/action.yaml?ref=main`]: null }
  const { writes, lines } = runWith(withWorkflow('- uses: ./.github/actions/gone\n', gone))
  assert.equal(locksActions(writes), false)
  assert.ok(lines.some((line) => line.includes('./.github/actions/gone')))
})

test('reads the action at the repo root for uses ./', () => {
  const routes = withWorkflow('- uses: ./\n', { [`GET ${BASE}/contents/action.yml?ref=main`]: { content: encode(`- uses: actions/checkout@${SHA}\n`) } })
  const { writes, lines } = runWith(routes)
  assert.deepEqual({ locks: locksActions(writes), named: lines.some((line) => line.includes('./ (no action.yml)')) }, { locks: true, named: false })
})

test('reads the action at the repo root from action.yaml when it has no action.yml', () => {
  const routes = withWorkflow('- uses: ./\n', { [`GET ${BASE}/contents/action.yml?ref=main`]: null, [`GET ${BASE}/contents/action.yaml?ref=main`]: { content: encode('- uses: third/party@v1\n') } })
  assert.ok(runWith(routes).lines.some((line) => line.includes('third/party@v1')))
})

test('does not look for an action file behind a local reusable workflow', () => {
  const { writes } = runWith(withWorkflow('    uses: ./.github/workflows/shared.yml\n'))
  assert.equal(locksActions(writes), true)
})

test('reads each local action one time when local actions call each other', () => {
  const routes = withWorkflow('- uses: ./a\n', { ...localAction('a', '- uses: ./b\n'), ...localAction('b', '- uses: ./a\n') })
  const { calls, writes } = runWith(routes)
  assert.equal(calls.filter((call) => call.path === `${BASE}/contents/a/action.yml?ref=main`).length, 1)
  assert.equal(locksActions(writes), true)
})

test('keeps action permissions and names a workflow too large to scan', () => {
  const routes = {
    ...withWorkflow(''),
    [`GET ${BASE}/contents/.github/workflows/ci.yml?ref=main`]: { content: '', encoding: 'none' },
  }
  const { writes, lines } = runWith(routes)
  assert.equal(locksActions(writes), false)
  assert.ok(lines.some((line) => line.includes('.github/workflows/ci.yml (over 1 MB, not scanned)')))
})

const dryRunLines = (info) => {
  const routes = { ...baseRoutes(), [`GET ${BASE}`]: { default_branch: 'main', visibility: 'public', permissions: { admin: true }, ...info } }
  return runWith(routes, [REPO, '--dry-run', '--verbose']).lines
}

test('tells the user to run the formatter of the repo when a format check fails on the baseline PR', () => {
  const pull = runWithoutRulesets().writes.find((call) => call.path === `${BASE}/pulls`)
  assert.match(pull.body.body, /format check fails/)
  assert.match(pull.body.body, /formatter/)
})

const settingsLine = (lines) => lines.find((line) => line.startsWith(`PATCH ${BASE}:`))

test('a dry run shows each repo setting that changes, with its old and new value', () => {
  const line = settingsLine(dryRunLines({ allow_merge_commit: true, has_wiki: false }))
  assert.ok(line.includes('allow_merge_commit: true -> false'))
  assert.equal(line.includes('has_wiki'), false)
})

test('a dry run says when no repo setting changes', () => {
  const current = {
    allow_squash_merge: true, allow_merge_commit: false, allow_rebase_merge: false, squash_merge_commit_title: 'PR_TITLE',
    squash_merge_commit_message: 'PR_BODY', delete_branch_on_merge: true, allow_auto_merge: true, has_wiki: false, has_projects: false,
  }
  assert.equal(settingsLine(dryRunLines(current)), `PATCH ${BASE}: no change (allow_squash_merge, allow_merge_commit, allow_rebase_merge, squash_merge_commit_title, squash_merge_commit_message, delete_branch_on_merge, has_wiki, has_projects)`)
})

test('a dry run shows the body of the other requests', () => {
  const lines = dryRunLines({})
  assert.ok(lines.includes(`PUT ${BASE}/actions/permissions/workflow {"default_workflow_permissions":"read","can_approve_pull_request_reviews":false}`))
})

const SECURITY_PR_NOTE = /Dependabot can open one security PR for each known vulnerability/

test('a dry run warns that Dependabot can open security PRs after the run', () => {
  assert.ok(runWith(baseRoutes(), [REPO, '--dry-run']).lines.some((line) => SECURITY_PR_NOTE.test(line)))
})

test('a real run warns that Dependabot can open security PRs after the run', () => {
  assert.ok(runWith(baseRoutes()).lines.some((line) => SECURITY_PR_NOTE.test(line)))
})

const RENOVATE_PATHS = [
  'renovate.json',
  'renovate.json5',
  '.renovaterc',
  '.renovaterc.json',
  '.renovaterc.json5',
  '.github/renovate.json',
  '.github/renovate.json5',
  '.gitlab/renovate.json',
  '.gitlab/renovate.json5',
]
const SECURITY_FIXES_PATH = `${BASE}/automated-security-fixes`
const RENOVATE_NOTE = /Renovate/

const withFile = (routes, path, text) => ({ ...routes, [`GET ${BASE}/contents/${path}?ref=main`]: { content: encode(text) } })

const sendsSecurityFixes = (writes) => writes.some((call) => call.path === SECURITY_FIXES_PATH)

test('does not turn on Dependabot security updates when the repo has a Renovate config file', () => {
  for (const path of RENOVATE_PATHS) {
    assert.equal(sendsSecurityFixes(runWith(withFile(baseRoutes(), path, '{}')).writes), false, path)
  }
})

for (const path of RENOVATE_PATHS) {
  test(`names ${path} as the reason to leave Dependabot security updates as they are`, () => {
    const { lines } = runWith(withFile(baseRoutes(), path, '{}'), [REPO, '--dry-run'])
    assert.ok(lines.some((line) => RENOVATE_NOTE.test(line) && line.includes(path)))
  })
}

test('does not turn on Dependabot security updates when package.json has a renovate key', () => {
  const routes = withFile(baseRoutes(), 'package.json', JSON.stringify({ name: 'app', renovate: { extends: ['config:recommended'] } }))
  assert.equal(sendsSecurityFixes(runWith(routes).writes), false)
})

test('names package.json as the reason when its renovate key configures Renovate', () => {
  const routes = withFile(baseRoutes(), 'package.json', JSON.stringify({ renovate: {} }))
  const { lines } = runWith(routes, [REPO, '--dry-run'])
  assert.ok(lines.some((line) => RENOVATE_NOTE.test(line) && line.includes('package.json')))
})

test('turns on Dependabot security updates when package.json has no renovate key', () => {
  const routes = withFile(baseRoutes(), 'package.json', JSON.stringify({ name: 'app', config: { renovate: true } }))
  assert.ok(sendsSecurityFixes(runWith(routes).writes))
})

test('turns on Dependabot security updates when package.json is not valid JSON', () => {
  assert.ok(sendsSecurityFixes(runWith(withFile(baseRoutes(), 'package.json', '{ "renovate": ')).writes))
})

test('turns on Dependabot security updates when the repo has no Renovate config', () => {
  const { writes, lines } = runWith(baseRoutes())
  assert.ok(sendsSecurityFixes(writes))
  assert.equal(lines.some((line) => RENOVATE_NOTE.test(line)), false)
})

test('keeps Dependabot alerts on when the repo has a Renovate config', () => {
  assert.ok(runWith(withFile(baseRoutes(), 'renovate.json', '{}')).writes.some((call) => call.path === `${BASE}/vulnerability-alerts`))
})

test('gives no security PR note when the repo has a Renovate config', () => {
  const { lines } = runWith(withFile(baseRoutes(), 'renovate.json', '{}'), [REPO, '--dry-run'])
  assert.equal(lines.some((line) => SECURITY_PR_NOTE.test(line)), false)
})

test('does not turn on Dependabot security updates on a repo with no rulesets and a Renovate config', () => {
  const { gh, calls } = rulesetsForbidden(withFile(privateRoutes(), 'renovate.json', '{}'))
  run([REPO], { gh, ...approving, log: () => {} })
  assert.equal(sendsSecurityFixes(calls.filter((call) => call.method !== 'GET')), false)
})

const PLANNED_REQUEST = /^(PUT|POST|PATCH) ([^\s:]+)/
const BASELINE_PR_WRITE = new RegExp(`^${BASE}/(git/|pulls$)`)

const plannedRequests = (lines) => lines.map((line) => PLANNED_REQUEST.exec(line)).filter(Boolean).map(([, method, path]) => `${method} ${path}`)

test('a dry run and a real run send the same requests when the repo has a Renovate config', () => {
  const routes = withFile(baseRoutes(), '.github/renovate.json5', '{}')
  const planned = plannedRequests(runWith(routes, [REPO, '--dry-run', '--verbose']).lines)
  const sent = runWith(routes).writes.filter((call) => !BASELINE_PR_WRITE.test(call.path)).map((call) => `${call.method} ${call.path}`)
  assert.deepEqual(sent, planned)
})

test('a dry run on a public repo shows the request that turns on private vulnerability reporting', () => {
  const { lines } = runWith(baseRoutes(), [REPO, '--dry-run', '--verbose'])
  assert.ok(lines.includes(`PUT ${BASE}/private-vulnerability-reporting`))
})

test('a run on a private repo does not turn on private vulnerability reporting', () => {
  const { writes } = runWith(privateRoutes())
  assert.equal(writes.some((call) => call.path === `${BASE}/private-vulnerability-reporting`), false)
})

const DEFAULT_SETUP = `${BASE}/code-scanning/default-setup`

test('a dry run on a public repo shows the CodeQL default setup request', () => {
  const { lines } = runWith(baseRoutes(), [REPO, '--dry-run', '--verbose'])
  assert.ok(lines.includes(`PATCH ${DEFAULT_SETUP} {"state":"configured"}`))
})

test('turns on the CodeQL default setup on a public repo', () => {
  const { writes } = runWith(baseRoutes())
  assert.ok(writes.some((call) => call.method === 'PATCH' && call.path === DEFAULT_SETUP))
})

test('skips the CodeQL default setup on a private repo and gives the reason', () => {
  const { writes, lines } = runWith(privateRoutes())
  assert.equal(writes.some((call) => call.path === DEFAULT_SETUP), false)
  assert.equal(lines.filter((line) => line.includes('GitHub Code Security')).length, 1)
})

test('a run on a private repo gives the reason it skips secret scanning and push protection', () => {
  const { lines } = runWith(privateRoutes())
  assert.ok(lines.find((line) => line.startsWith('Skipped on a private repo:')).includes('secret scanning and push protection (paid GitHub Secret Protection licence)'))
})

test('a run on a private repo gives the reason it skips private vulnerability reporting', () => {
  const { lines } = runWith(privateRoutes())
  assert.ok(lines.find((line) => line.startsWith('Skipped on a private repo:')).includes('private vulnerability reporting (public repos only)'))
})

test('a run on a public repo gives no reason for skipped security features', () => {
  const { lines } = runWith(baseRoutes())
  assert.equal(lines.some((line) => line.startsWith('The command skips')), false)
})

const PERMISSIONS_WARNING = 'no permissions: block'
const PUSH_WARNING = 'push to the default branch'

const warningLine = (lines, text) => lines.find((line) => line.includes(text))

test('a dry run names each workflow with no permissions block', () => {
  const { lines } = runWith(withWorkflow('jobs:\n  test:\n    runs-on: ubuntu-latest\n'), [REPO, '--dry-run'])
  assert.ok(warningLine(lines, PERMISSIONS_WARNING).includes('.github/workflows/ci.yml'))
})

test('a real run names each workflow with no permissions block', () => {
  const { lines } = runWith(withWorkflow('jobs:\n  test:\n    runs-on: ubuntu-latest\n'))
  assert.ok(warningLine(lines, PERMISSIONS_WARNING).includes('.github/workflows/ci.yml'))
})

test('the permissions warning says that a step that reads PRs or issues through the API also fails', () => {
  const { lines } = runWith(withWorkflow('jobs:\n  test:\n    runs-on: ubuntu-latest\n'), [REPO, '--dry-run'])
  assert.ok(warningLine(lines, PERMISSIONS_WARNING).includes('reads PRs or issues through the API'))
})

test('does not name a workflow that has a permissions block', () => {
  const { lines } = runWith(withWorkflow('permissions:\n  contents: read\njobs:\n  test:\n    runs-on: ubuntu-latest\n'), [REPO, '--dry-run'])
  assert.equal(warningLine(lines, PERMISSIONS_WARNING), undefined)
})

test('names a workflow that looks like it pushes to the default branch, with the pattern it matches', () => {
  for (const pattern of ['git push', 'changesets/action', 'semantic-release']) {
    const { lines } = runWith(withWorkflow(`permissions:\n  contents: write\nsteps:\n  - run: ${pattern}\n`), [REPO, '--dry-run'])
    assert.ok(warningLine(lines, PUSH_WARNING)?.includes(`.github/workflows/ci.yml (${pattern})`), pattern)
  }
})

const pushStep = (command) => `permissions:\n  contents: write\nsteps:\n  - run: |\n      git tag v0.0.0\n      ${command}\n`

test('does not name a workflow that pushes only tags', () => {
  for (const command of ['git push origin --tags', 'git push --tags', 'git push origin refs/tags/v0.0.0', 'git push origin +refs/tags/v0.0.0:refs/tags/v0.0.0']) {
    const { lines } = runWith(withWorkflow(pushStep(command)), [REPO, '--dry-run'])
    assert.equal(warningLine(lines, PUSH_WARNING), undefined, command)
  }
})

test('names a workflow that pushes a branch, with the full command line', () => {
  for (const command of ['git push origin main', 'git push origin HEAD:main --force', 'git push --tags origin main', 'git push origin main refs/tags/v0.0.0', 'git push --follow-tags']) {
    const { lines } = runWith(withWorkflow(pushStep(command)), [REPO, '--dry-run'])
    assert.ok(warningLine(lines, PUSH_WARNING)?.includes(`.github/workflows/ci.yml (${command})`), command)
  }
})

test('does not name a workflow that pushes only to a branch other than the default branch', () => {
  const commands = ['git push origin output', 'git push --force origin HEAD:output', 'git push origin +HEAD:refs/heads/gh-pages', 'git push -q --force "https://x-access-token:${{ github.token }}@github.com/${{ github.repository }}.git" output']
  for (const command of commands) {
    const { lines } = runWith(withWorkflow(pushStep(command)), [REPO, '--dry-run'])
    assert.equal(warningLine(lines, PUSH_WARNING), undefined, command)
  }
})

test('names a workflow that pushes to the default branch, to HEAD, or to a branch that an expression gives', () => {
  for (const command of ['git push origin HEAD', 'git push origin refs/heads/main', 'git push origin output main', 'git push origin ${{ github.ref_name }}', 'git push origin']) {
    const { lines } = runWith(withWorkflow(pushStep(command)), [REPO, '--dry-run'])
    assert.ok(warningLine(lines, PUSH_WARNING)?.includes(`.github/workflows/ci.yml (${command})`), command)
  }
})

test('names only the branch push when a step pushes tags and a branch', () => {
  const { lines } = runWith(withWorkflow(pushStep('git push origin --tags && git push origin main')), [REPO, '--dry-run'])
  assert.ok(warningLine(lines, PUSH_WARNING)?.includes('.github/workflows/ci.yml (git push origin main)'))
})

test('a real run names a workflow that looks like it pushes to the default branch', () => {
  const { lines } = runWith(withWorkflow('permissions:\n  contents: write\nsteps:\n  - run: git push\n'))
  assert.ok(warningLine(lines, PUSH_WARNING).includes('.github/workflows/ci.yml'))
})

test('does not name a workflow that does not push', () => {
  const { lines } = runWith(withWorkflow('permissions:\n  contents: read\nsteps:\n  - run: npm test\n'), [REPO, '--dry-run'])
  assert.equal(warningLine(lines, PUSH_WARNING), undefined)
})

test('does not warn about a push when the repo cannot have a ruleset', () => {
  const routes = withWorkflow('permissions:\n  contents: write\nsteps:\n  - run: git push\n', privateRoutes())
  const { gh } = rulesetsForbidden(routes)
  const lines = []
  run([REPO, '--dry-run'], { gh, ...approving, log: (line) => lines.push(line) })
  assert.equal(warningLine(lines, PUSH_WARNING), undefined)
})

test('reads each workflow one time for the action scan and the token warnings', () => {
  const { calls } = runWith(withWorkflow('steps:\n  - run: git push\n'), [REPO, '--dry-run'])
  assert.equal(calls.filter((call) => call.path === `${BASE}/contents/.github/workflows/ci.yml?ref=main`).length, 1)
})

const TITLE_ACTION = `amannn/action-semantic-pull-request@${SHA}`

const withTitleAction = () => ({
  ...baseRoutes(),
  [`GET ${BASE}/contents/.github/workflows?ref=main`]: [{ name: 'pr-title.yml', path: '.github/workflows/pr-title.yml' }],
  [`GET ${BASE}/contents/.github/workflows/pr-title.yml?ref=main`]: { content: encode(`- uses: ${TITLE_ACTION}\n`) },
})

const titleWarning = (lines) => lines.find((line) => line.includes('two title checks'))

test('warns when a workflow on the default branch already checks the PR title', () => {
  const line = titleWarning(runWith(withTitleAction(), [REPO, '--dry-run']).lines)
  assert.ok(line.includes(`.github/workflows/pr-title.yml (${TITLE_ACTION})`))
  assert.ok(line.includes(TITLE_WORKFLOW))
})

test('reads each workflow one time to find the actions and the title checks', () => {
  const { calls } = runWith(withTitleAction(), [REPO, '--dry-run'])
  assert.equal(calls.filter((call) => call.path === `${BASE}/contents/.github/workflows/pr-title.yml?ref=main`).length, 1)
})

test('gives no title check warning when no workflow checks the PR title', () => {
  assert.equal(titleWarning(runWith(withWorkflow(`- uses: actions/checkout@${SHA}\n`), [REPO, '--dry-run']).lines), undefined)
})

test('warns about a second title check when the repo cannot have a ruleset', () => {
  const routes = { ...withTitleAction(), [`GET ${BASE}`]: privateRoutes()[`GET ${BASE}`] }
  const { gh } = rulesetsForbidden(routes)
  const lines = []
  run([REPO, '--dry-run'], { gh, ...approving, log: (line) => lines.push(line) })
  assert.ok(titleWarning(lines))
})

const TITLE_SCRIPT = '.github/scripts/check-conventional-title.mjs'
const OWN_TITLE_PATH = '.github/workflows/pull-request.yml'
const OWN_TITLE_JOB = 'jobs:\n  title:\n    name: Conventional Commits\n    runs-on: ubuntu-latest\n'

const withOwnTitleJob = (on = 'on:\n  pull_request:\n', steps = '') => ({
  ...baseRoutes(),
  [`GET ${BASE}/contents/.github/workflows?ref=main`]: [{ name: 'pull-request.yml', path: OWN_TITLE_PATH }],
  [`GET ${BASE}/contents/${OWN_TITLE_PATH}?ref=main`]: { content: encode(`name: Pull request checks\n${on}${OWN_TITLE_JOB}${steps}`) },
})

test('leaves the title workflow out of the baseline PR when a workflow the repo wrote has a Conventional Commits job', () => {
  const paths = treePaths(runWith(withOwnTitleJob()).writes)
  assert.equal(paths.includes(TITLE_WORKFLOW), false)
  assert.ok(paths.includes(TITLE_SCRIPT))
})

const withOwnGuide = (routes, text, path = 'CONTRIBUTING.md') => ({ ...routes, [`GET ${BASE}/contents/${path}?ref=main`]: { content: encode(text) } })

test('leaves the title script out when the repo has its own title job and a guide that does not name the script', () => {
  const paths = treePaths(runWith(withOwnGuide(withOwnTitleJob(), 'Run npm test before you open a PR.\n')).writes)
  assert.equal(paths.includes(TITLE_SCRIPT), false)
})

test('leaves the title script out when the guide that does not name the script is in .github', () => {
  const paths = treePaths(runWith(withOwnGuide(withOwnTitleJob(), 'Run npm test.\n', '.github/CONTRIBUTING.md')).writes)
  assert.equal(paths.includes(TITLE_SCRIPT), false)
})

test('keeps the title script when the repo has its own title job and a guide that names the script', () => {
  const paths = treePaths(runWith(withOwnGuide(withOwnTitleJob(), `Run node ${TITLE_SCRIPT} 'fix: correct the total'.\n`)).writes)
  assert.ok(paths.includes(TITLE_SCRIPT))
})

test('keeps the title script when the repo has its own guide but no title job', () => {
  const paths = treePaths(runWith(withOwnGuide(baseRoutes(), 'Run npm test.\n')).writes)
  assert.ok(paths.includes(TITLE_SCRIPT))
})

test('leaves the title workflow out when the Conventional Commits job name is a folded block scalar', () => {
  const routes = {
    ...withOwnTitleJob(),
    [`GET ${BASE}/contents/${OWN_TITLE_PATH}?ref=main`]: { content: encode('on:\n  pull_request:\njobs:\n  title:\n    name: >-\n      Conventional Commits\n    runs-on: ubuntu-latest\n') },
  }
  assert.equal(treePaths(runWith(routes).writes).includes(TITLE_WORKFLOW), false)
})

test('requires the title check that a workflow the repo wrote reports', () => {
  assert.deepEqual(requiredChecks(runWith(withOwnTitleJob()).writes), [TITLE_CHECK])
})

test('a dry run names the workflow that holds the existing title check', () => {
  const { lines } = runWith(withOwnTitleJob(), [REPO, '--dry-run'])
  assert.ok(lines.includes(`${OWN_TITLE_PATH} has a job named ${TITLE_CHECK}, so the command does not add ${TITLE_WORKFLOW}.`), lines.join('\n'))
  assert.equal(lines.some((line) => line.includes('not required yet')), false)
})

test('a rerun with every other template file does not name a baseline PR for the existing title check', () => {
  const routes = withOnlyMissing(withOwnTitleJob(), TITLE_WORKFLOW)
  const { lines, writes } = runWith(routes, [REPO, '--dry-run'])
  assert.equal(writes.length, 0)
  assert.equal(lines.some((line) => line.includes(TITLE_CHECK) && line.includes('baseline PR')), false, lines.join('\n'))
})

test('gives no second title check warning when the repo job uses a title check action', () => {
  const steps = `    steps:\n      - uses: ${TITLE_ACTION}\n`
  assert.equal(titleWarning(runWith(withOwnTitleJob(undefined, steps), [REPO, '--dry-run']).lines), undefined)
})

test('adds the title workflow when the Conventional Commits job of the repo does not run on pull requests', () => {
  const { writes } = runWith(withOwnTitleJob('on: push\n'))
  assert.ok(treePaths(writes).includes(TITLE_WORKFLOW))
  assert.deepEqual(requiredChecks(writes), [])
})

const ownedBy = (type, visibility = 'public') => ({
  ...baseRoutes(),
  [`GET ${BASE}`]: { default_branch: 'main', visibility, permissions: { admin: true }, owner: { type } },
})

const mergeQueueRun = (routes) => runWith(routes, [REPO, '--merge-queue', '--check', 'Tests'])

const rulesetRules = (writes) => writes.find((call) => call.path === `${BASE}/rulesets`).body.rules

const hasMergeQueue = (writes) => rulesetRules(writes).some((rule) => rule.type === 'merge_queue')

const isStrict = (writes) => rulesetRules(writes).find((rule) => rule.type === 'required_status_checks').parameters.strict_required_status_checks_policy

const STRICT_QUEUE_NOTE = 'The merge queue tests each PR on the latest default branch, so --strict-checks changes nothing.'

const hasMergeQueueNote = (lines) => lines.some((line) => line.includes('A merge queue needs a public repo that an organization owns'))

test('adds a merge queue to the baseline ruleset of a public repo that an organization owns', () => {
  const { writes } = mergeQueueRun(ownedBy('Organization'))
  assert.equal(hasMergeQueue(writes), true)
  assert.equal(isStrict(writes), false)
})

test('a merge queue keeps the up-to-date setting off with the strict checks flag, and a note names the reason', () => {
  const { writes, lines } = runWith(ownedBy('Organization'), [REPO, '--merge-queue', '--check', 'Tests', '--strict-checks'])
  assert.equal(isStrict(writes), false)
  assert.ok(lines.includes(STRICT_QUEUE_NOTE), lines.join('\n'))
})

test('applies the baseline without a merge queue to a repo that a personal account owns', () => {
  const { writes, lines } = mergeQueueRun(ownedBy('User'))
  assert.equal(hasMergeQueue(writes), false)
  assert.equal(isStrict(writes), false)
  assert.ok(writes.some((call) => call.path === `${BASE}/vulnerability-alerts`))
  assert.ok(hasMergeQueueNote(lines))
})

test('gives no merge queue to a private repo that an organization owns, whatever its plan', () => {
  const routes = { ...ownedBy('Organization', 'private'), ['GET orgs/octo']: { login: 'octo', plan: { name: 'enterprise' } } }
  const { writes, lines, calls } = mergeQueueRun(routes)
  assert.equal(hasMergeQueue(writes), false)
  assert.equal(isStrict(writes), false)
  assert.ok(hasMergeQueueNote(lines))
  assert.equal(calls.some((call) => call.path.startsWith('orgs/')), false)
})

test('gives the merge queue note and the no-ruleset note when a private repo cannot have a ruleset', () => {
  const { lines } = runWithoutRulesets([REPO, '--merge-queue', '--check', 'Tests', '--dry-run'])
  assert.ok(hasMergeQueueNote(lines))
  assert.ok(lines.some((line) => /no ruleset/.test(line)))
})

test('gives no merge queue note without the flag when a private repo cannot have a ruleset', () => {
  const { lines } = runWithoutRulesets([REPO, '--dry-run'])
  assert.equal(hasMergeQueueNote(lines), false)
})

const QUEUE_WARNING = 'no workflow with a merge_group trigger'

const ciWorkflow = (on) => `name: CI\n${on}\npermissions:\n  contents: read\njobs:\n  test:\n    name: Tests\n    runs-on: ubuntu-latest\n`

const queueRoutes = (on, owner = 'Organization') => ({ ...withWorkflow(ciWorkflow(on)), [`GET ${BASE}`]: ownedBy(owner)[`GET ${BASE}`] })

const queueLines = (routes, argv = [REPO, '--merge-queue', '--check', 'Tests', '--check', 'Lint', '--dry-run']) => runWith(routes, argv).lines

test('names each check that no workflow with a merge_group trigger defines', () => {
  const line = warningLine(queueLines(queueRoutes('on: [pull_request, push]')), QUEUE_WARNING)
  assert.ok(line.endsWith(': Tests, Lint. Add the merge_group trigger to the workflow of each check.'), line)
})

test('does not name a check whose job is in a workflow with a merge_group trigger', () => {
  const line = warningLine(queueLines(queueRoutes('on: [pull_request, merge_group]')), QUEUE_WARNING)
  assert.ok(line.includes(': Lint.'), line)
})

test('does not name a matrix check whose job is in a workflow with a merge_group trigger', () => {
  const lines = queueLines(queueRoutes('on: [pull_request, merge_group]'), [REPO, '--merge-queue', '--check', 'Tests (ubuntu-latest, 22)', '--dry-run'])
  assert.equal(warningLine(lines, QUEUE_WARNING), undefined)
})

test('names a check that only starts with the name of a job in a workflow with a merge_group trigger', () => {
  const lines = queueLines(queueRoutes('on: [pull_request, merge_group]'), [REPO, '--merge-queue', '--check', 'Tests extra', '--dry-run'])
  assert.ok(warningLine(lines, QUEUE_WARNING)?.includes(': Tests extra.'))
})

test('gives no merge_group warning without the merge queue flag', () => {
  const lines = queueLines(queueRoutes('on: pull_request'), [REPO, '--check', 'Tests', '--dry-run'])
  assert.equal(warningLine(lines, QUEUE_WARNING), undefined)
})

test('gives no merge_group warning when the merge queue does not apply to the repo', () => {
  assert.equal(warningLine(queueLines(queueRoutes('on: pull_request', 'User')), QUEUE_WARNING), undefined)
})

const BASELINE_RULESET_ID = 7

const fullBaselineRepo = () => ({
  default_branch: 'main', visibility: 'public', permissions: { admin: true },
  allow_squash_merge: true, allow_merge_commit: false, allow_rebase_merge: false, squash_merge_commit_title: 'PR_TITLE',
  squash_merge_commit_message: 'PR_BODY', delete_branch_on_merge: true, allow_auto_merge: true, has_wiki: false, has_projects: false,
  security_and_analysis: {
    secret_scanning: { status: 'enabled' },
    secret_scanning_push_protection: { status: 'enabled' },
    dependabot_security_updates: { status: 'enabled' },
  },
})

const fullBaselineRuleset = () => ({
  id: BASELINE_RULESET_ID,
  source_type: 'Repository',
  ...rulesetBody({ checks: [{ context: TITLE_CHECK, appId: GITHUB_ACTIONS_APP_ID }], approvals: 0, mergeQueue: false }),
})

const fullBaselineRoutes = () => {
  const routes = {
    ...baseRoutes(),
    [`GET ${BASE}`]: fullBaselineRepo(),
    [`GET ${BASE}/rulesets`]: [listedRuleset(BASELINE_RULESET_ID, 'baseline')],
    [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: fullBaselineRuleset(),
    [`GET ${BASE}/vulnerability-alerts`]: {},
    [`GET ${BASE}/automated-security-fixes`]: { enabled: true, paused: false },
    [`GET ${BASE}/actions/permissions/workflow`]: { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false },
    [`GET ${BASE}/actions/permissions`]: { enabled: true, allowed_actions: 'selected', sha_pinning_required: true, selected_actions_url: 'url' },
    [`GET ${BASE}/actions/permissions/selected-actions`]: { github_owned_allowed: true, verified_allowed: false, patterns_allowed: [] },
    [`GET ${BASE}/private-vulnerability-reporting`]: { enabled: true },
    [`GET ${BASE}/code-scanning/default-setup`]: { state: 'configured', languages: ['javascript-typescript'], query_suite: 'default' },
  }
  for (const file of readTemplateFiles()) routes[`GET ${BASE}/contents/${file.path}?ref=main`] = { content: encode(file.content) }
  return routes
}

const REQUEST_LINE = /^(PUT|POST|PATCH) /
const NO_CHANGE_LINE = /: no change( \([\w, ]+\))?$/

const rulesetBlock = (lines, path) => {
  const start = lines.findIndex((line) => line.startsWith(`PUT ${path}`) || line.startsWith(`POST ${path}`))
  const end = lines.findIndex((line, index) => index > start && !line.startsWith('  '))
  return lines.slice(start, end)
}

const requestLines = (routes) => runWith(routes, [REPO, '--dry-run', '--verbose']).lines.filter((line) => REQUEST_LINE.test(line))

const requestLine = (routes, path) => requestLines(routes).find((line) => line.startsWith(`PUT ${path}`) || line.startsWith(`PATCH ${path}`))

test('a dry run names the fields of each repo settings request that shows no change', () => {
  const lines = requestLines(fullBaselineRoutes()).filter((line) => line.startsWith(`PATCH ${BASE}:`))
  assert.ok(lines.includes(`PATCH ${BASE}: no change (allow_auto_merge)`), lines.join('\n'))
  assert.ok(lines.some((line) => line.startsWith(`PATCH ${BASE}: no change (allow_squash_merge, allow_merge_commit,`)), lines.join('\n'))
  assert.equal(new Set(lines).size, lines.length)
})

test('a dry run on a repo with the full baseline shows no change on each request', () => {
  const lines = requestLines(fullBaselineRoutes())
  assert.equal(lines.length, 11)
  assert.deepEqual(lines.filter((line) => !NO_CHANGE_LINE.test(line)), [])
})

const withStrict = (strict, routes = fullBaselineRoutes()) => {
  const ruleset = routes[`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]
  const rules = ruleset.rules.map((rule) => (rule.type === 'required_status_checks' ? { ...rule, parameters: { ...rule.parameters, strict_required_status_checks_policy: strict } } : rule))
  return { ...routes, [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: { ...ruleset, rules } }
}

const STRICT_FIELD = 'required_status_checks.strict_required_status_checks_policy'

test('a bare rerun keeps the up-to-date setting that the owner turned off', () => {
  assert.equal(requestLine(withStrict(false), `${BASE}/rulesets/${BASELINE_RULESET_ID}`), `PUT ${BASE}/rulesets/${BASELINE_RULESET_ID}: no change`)
})

const firstRunStrict = (flags = []) => {
  const { writes } = runWith(baseRoutes(), [REPO, '--check', 'Tests', ...flags])
  return writes.find(isRulesetWrite).body.rules.find((entry) => entry.type === 'required_status_checks').parameters.strict_required_status_checks_policy
}

test('a first run leaves the up-to-date setting of the required checks off', () => {
  assert.equal(firstRunStrict(), false)
})

test('a first run with the strict checks flag turns on the up-to-date setting', () => {
  assert.equal(firstRunStrict(['--strict-checks']), true)
})

const STRICT_NO_CHECK_NOTE = '--strict-checks needs a required check. Give it again on the run after the baseline PR merges.'

test('a first run with the strict checks flag and no required check names the run that applies it', () => {
  assert.ok(runWith(baseRoutes(), [REPO, '--strict-checks', '--dry-run']).lines.includes(STRICT_NO_CHECK_NOTE))
})

test('a first run with the strict checks flag and a required check gives no note about it', () => {
  assert.equal(runWith(baseRoutes(), [REPO, '--strict-checks', '--check', 'Tests', '--dry-run']).lines.includes(STRICT_NO_CHECK_NOTE), false)
})

test('a bare rerun keeps the up-to-date setting that an earlier run turned on', () => {
  assert.equal(requestLine(withStrict(true), `${BASE}/rulesets/${BASELINE_RULESET_ID}`), `PUT ${BASE}/rulesets/${BASELINE_RULESET_ID}: no change`)
})

test('a dry run with the strict checks flag names the up-to-date setting that the ruleset write turns on', () => {
  const { lines } = runWith(withStrict(false), [REPO, '--strict-checks', '--dry-run', '--verbose'])
  assert.ok(lines.includes(`Changes the baseline ruleset: ${STRICT_FIELD} (false -> true)`), lines.join('\n'))
})

test('a dry run with the reset flag names the up-to-date setting that the ruleset write turns off', () => {
  const { lines } = runWith(withStrict(true), [REPO, '--reset', '--dry-run', '--verbose'])
  assert.ok(lines.some((line) => line.includes(`${STRICT_FIELD} (true -> false)`)), lines.join('\n'))
})

test('a dry run shows the request when Dependabot alerts are off', () => {
  const routes = { ...fullBaselineRoutes(), [`GET ${BASE}/vulnerability-alerts`]: null }
  assert.equal(requestLine(routes, `${BASE}/vulnerability-alerts`), `PUT ${BASE}/vulnerability-alerts`)
})

test('a dry run shows no change when automated security fixes are on', () => {
  const routes = { ...fullBaselineRoutes(), [`GET ${SECURITY_FIXES_PATH}`]: { enabled: true, paused: false } }
  assert.equal(requestLine(routes, SECURITY_FIXES_PATH), `PUT ${SECURITY_FIXES_PATH}: no change`)
})

test('a dry run shows the current and new value when automated security fixes are off', () => {
  const routes = { ...fullBaselineRoutes(), [`GET ${SECURITY_FIXES_PATH}`]: { enabled: false, paused: false } }
  assert.equal(requestLine(routes, SECURITY_FIXES_PATH), `PUT ${SECURITY_FIXES_PATH}: enabled: false -> true`)
})

test('a dry run shows an unknown current value when GitHub does not give the automated security fixes state', () => {
  const routes = { ...fullBaselineRoutes(), [`GET ${SECURITY_FIXES_PATH}`]: null }
  assert.equal(requestLine(routes, SECURITY_FIXES_PATH), `PUT ${SECURITY_FIXES_PATH}: enabled: unknown -> true`)
})

test('the fake gh gives the automated security fixes state of a new repo', () => {
  assert.equal(requestLine(baseRoutes(), SECURITY_FIXES_PATH), `PUT ${SECURITY_FIXES_PATH}: enabled: false -> true`)
})

test('a dry run shows the request when private vulnerability reporting is off', () => {
  const routes = { ...fullBaselineRoutes(), [`GET ${BASE}/private-vulnerability-reporting`]: { enabled: false } }
  assert.equal(requestLine(routes, `${BASE}/private-vulnerability-reporting`), `PUT ${BASE}/private-vulnerability-reporting`)
})

test('a dry run shows the body when a nested setting differs', () => {
  const repo = fullBaselineRepo()
  const routes = { ...fullBaselineRoutes(), [`GET ${BASE}`]: { ...repo, security_and_analysis: { secret_scanning: { status: 'disabled' } } } }
  assert.ok(requestLines(routes).some((line) => line.startsWith(`PATCH ${BASE} {"security_and_analysis"`)))
})

test('a dry run shows the body when an allowed action pattern differs', () => {
  const path = `${BASE}/actions/permissions/selected-actions`
  const routes = { ...fullBaselineRoutes(), [`GET ${path}`]: { github_owned_allowed: true, verified_allowed: false, patterns_allowed: ['third/*'] } }
  assert.ok(requestLine(routes, path).includes('"patterns_allowed":[]'))
})

test('a dry run shows the allowed actions request when the repo allows all actions', () => {
  const path = `${BASE}/actions/permissions/selected-actions`
  const body = JSON.stringify({ message: 'Conflict', errors: 'All actions and workflows are allowed on this repository', status: '409' })
  const routes = { ...fullBaselineRoutes(), [`GET ${BASE}/actions/permissions`]: { enabled: true, allowed_actions: 'all', sha_pinning_required: false } }
  const { gh } = failingOn(routes, (method, call) => method === 'GET' && call === path, { status: 409, message: errorMessage(body, 'gh: Conflict (HTTP 409)') })
  const lines = []
  run([REPO, '--dry-run', '--verbose'], { gh, ...approving, log: (line) => lines.push(line) })
  assert.ok(lines.includes(`PUT ${path} {"github_owned_allowed":true,"verified_allowed":false,"patterns_allowed":[]}`))
})

test('a dry run shows the ruleset body when a rule differs', () => {
  const ruleset = { ...fullBaselineRuleset(), rules: rulesetBody({ checks: [], approvals: 0, mergeQueue: false }).rules }
  const routes = { ...fullBaselineRoutes(), [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: ruleset }
  const block = rulesetBlock(runWith(routes, [REPO, '--dry-run', '--verbose']).lines, `${BASE}/rulesets/${BASELINE_RULESET_ID}`)
  assert.ok(block.some((line) => line.includes(`checks ${TITLE_CHECK} from GitHub Actions`)), block.join('\n'))
})

test('a dry run shows no change on the ruleset when GitHub lists the rules in another order', () => {
  const ruleset = fullBaselineRuleset()
  const routes = { ...fullBaselineRoutes(), [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: { ...ruleset, rules: [...ruleset.rules].reverse() } }
  assert.equal(requestLine(routes, `${BASE}/rulesets/${BASELINE_RULESET_ID}`), `PUT ${BASE}/rulesets/${BASELINE_RULESET_ID}: no change`)
})

test('a dry run shows the request when GitHub refuses to read the current value', () => {
  const path = `${BASE}/code-scanning/default-setup`
  const { gh } = failingOn(fullBaselineRoutes(), (method, call) => method === 'GET' && call === path, { status: 403, message: 'Forbidden' })
  const lines = []
  run([REPO, '--dry-run', '--verbose'], { gh, ...approving, log: (line) => lines.push(line) })
  assert.ok(lines.includes(`PATCH ${path} {"state":"configured"}`))
})

test('gives no security PR note when Dependabot security updates are already on', () => {
  assert.equal(runWith(fullBaselineRoutes(), [REPO, '--dry-run']).lines.some((line) => SECURITY_PR_NOTE.test(line)), false)
})

test('gives the security PR note when Dependabot security updates are off', () => {
  const routes = { ...fullBaselineRoutes(), [`GET ${BASE}/automated-security-fixes`]: { enabled: false, paused: false } }
  assert.ok(runWith(routes, [REPO, '--dry-run']).lines.some((line) => SECURITY_PR_NOTE.test(line)))
})

const writePaths = (writes) => writes.map((call) => `${call.method} ${call.path}`)

test('sends no write on a real run when the repo has the full baseline', () => {
  assert.deepEqual(writePaths(runWith(fullBaselineRoutes()).writes), [])
})

test('sends only the writes that the plan shows as a change on a real run', () => {
  const ruleset = { ...fullBaselineRuleset(), rules: rulesetBody({ checks: [], approvals: 0, mergeQueue: false }).rules }
  const routes = { ...fullBaselineRoutes(), [`GET ${BASE}/vulnerability-alerts`]: null, [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: ruleset }
  assert.deepEqual(writePaths(runWith(routes).writes), [`PUT ${BASE}/vulnerability-alerts`, `PUT ${BASE}/rulesets/${BASELINE_RULESET_ID}`])
})

test('sends the write on a real run when GitHub refuses to read the current value', () => {
  const path = `${BASE}/code-scanning/default-setup`
  const { gh, calls } = failingOn(fullBaselineRoutes(), (method, call) => method === 'GET' && call === path, { status: 403, message: 'Forbidden' })
  run([REPO], { gh, ...approving, log: () => {} })
  assert.deepEqual(writePaths(calls.filter((call) => call.method !== 'GET')), [`PATCH ${path}`])
})

test('reads the current value of each request one time on a real run', () => {
  const reads = runWith(fullBaselineRoutes()).calls.filter((call) => call.method === 'GET' && call.path === `${BASE}/actions/permissions/workflow`)
  assert.equal(reads.length, 1)
})

test('keeps action permissions and names a workflow that cannot be parsed', () => {
  const { writes, lines } = runWith(withWorkflow('on: push\njobs:\n  build:\n    steps:\n      - { uses: actions/checkout@v4\n'))
  assert.equal(locksActions(writes), false)
  assert.ok(lines.some((line) => line.startsWith('Action permissions not changed') && line.includes('.github/workflows/ci.yml')))
})

test('keeps action permissions when a workflow step uses an unpinned action in a flow mapping', () => {
  const { writes, lines } = runWith(withWorkflow('on: push\njobs:\n  build:\n    steps:\n      - { uses: third/party@v1 }\n'))
  assert.equal(locksActions(writes), false)
  assert.ok(lines.some((line) => line.includes('third/party@v1')))
})

test('names the owner and not the pin when a pinned action that GitHub does not own blocks the lock', () => {
  const { lines } = runWith(withWorkflow(`on: push\njobs:\n  build:\n    steps:\n      - uses: third/party@${SHA}\n`))
  const line = lines.find((text) => text.startsWith('Action permissions not changed'))
  assert.equal(line, `Action permissions not changed because of: third/party@${SHA} (not owned by GitHub).`)
})

const aliasedCheckout = (reference) => `on: push\njobs:\n  build:\n    steps:\n      - &checkout\n        uses: ${reference}\n  test:\n    steps:\n      - *checkout\n`

test('locks actions when a workflow with an anchor uses only pinned GitHub actions', () => {
  const { writes } = runWith(withWorkflow(aliasedCheckout(`actions/checkout@${SHA}`)))
  assert.equal(locksActions(writes), true)
})

test('keeps action permissions when an alias points to an unpinned action', () => {
  const { writes, lines } = runWith(withWorkflow(aliasedCheckout('actions/checkout@v4')))
  assert.equal(locksActions(writes), false)
  assert.ok(lines.some((line) => line.startsWith('Action permissions not changed') && line.includes('actions/checkout@v4 (not pinned to a full commit SHA)')))
})

const CUSTOM_CHECK = 'Tests'

const installedRuleset = (checks) => ({
  id: BASELINE_RULESET_ID,
  source_type: 'Repository',
  ...rulesetBody({ checks: checks.map((context) => ({ context, appId: GITHUB_ACTIONS_APP_ID })), approvals: 2, mergeQueue: true }),
})

const rerunRoutes = (checks, owner = 'Organization') => ({
  ...fullBaselineRoutes(),
  [`GET ${BASE}`]: { ...fullBaselineRepo(), owner: { type: owner } },
  [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: installedRuleset(checks),
})

const rulesetWrite = (writes) => writes.find((call) => call.path === `${BASE}/rulesets/${BASELINE_RULESET_ID}`)

const rerunRules = (flags = [], routes = rerunRoutes([CUSTOM_CHECK])) => rulesetWrite(runWith(routes, [REPO, ...flags]).writes).body.rules

const ruleOf = (rules, type) => rules.find((rule) => rule.type === type)

const rerunChecks = (rules) => ruleOf(rules, 'required_status_checks').parameters.required_status_checks.map((check) => check.context)

const privateOrgRoutes = (routes) => ({ ...routes, [`GET ${BASE}`]: { ...routes[`GET ${BASE}`], visibility: 'private' } })

test('a bare rerun keeps the installed merge queue on a private repo that an organization owns', () => {
  const { writes } = runWith(privateOrgRoutes(rerunRoutes([CUSTOM_CHECK])))
  assert.ok(ruleOf(rulesetWrite(writes).body.rules, 'merge_queue'))
})

test('gives no merge queue note when a rerun keeps the installed queue on a private organization repo', () => {
  assert.equal(hasMergeQueueNote(runWith(privateOrgRoutes(rerunRoutes([CUSTOM_CHECK])), [REPO, '--dry-run']).lines), false)
})

test('a bare rerun keeps the approvals of the installed ruleset', () => {
  assert.equal(ruleOf(rerunRules(), 'pull_request').parameters.required_approving_review_count, 2)
})

test('a bare rerun keeps the custom check and adds the title check when it is ready', () => {
  assert.deepEqual(rerunChecks(rerunRules()).sort(), [TITLE_CHECK, CUSTOM_CHECK].sort())
})

test('a bare rerun after the baseline PR merges requires the title check', () => {
  assert.deepEqual(rerunChecks(rerunRules([], rerunRoutes([]))), [TITLE_CHECK])
})

test('a bare rerun keeps the merge queue of the installed ruleset', () => {
  assert.ok(ruleOf(rerunRules(), 'merge_queue'))
})

test('a bare rerun sends no ruleset write when the installed ruleset already has the title check', () => {
  const { writes } = runWith(rerunRoutes([TITLE_CHECK, CUSTOM_CHECK]))
  assert.equal(writes.some((call) => call.path.startsWith(`${BASE}/rulesets`)), false)
})

test('parses the reset flag', () => {
  assert.equal(parseArgs([REPO, '--reset']).reset, true)
})

test('a rerun with the reset flag removes the installed approvals, checks and merge queue', () => {
  const rules = rerunRules(['--reset'])
  assert.equal(ruleOf(rules, 'pull_request').parameters.required_approving_review_count, 0)
  assert.deepEqual(rerunChecks(rules), [TITLE_CHECK])
  assert.equal(ruleOf(rules, 'merge_queue'), undefined)
})

test('a rerun with the reset flag uses only the flags of the run', () => {
  const rules = rerunRules(['--reset', '--approvals', '1', '--check', 'Lint'])
  assert.equal(ruleOf(rules, 'pull_request').parameters.required_approving_review_count, 1)
  assert.deepEqual(rerunChecks(rules).sort(), [TITLE_CHECK, 'Lint'].sort())
})

test('a rerun with an approval count replaces the installed approvals', () => {
  assert.equal(ruleOf(rerunRules(['--approvals', '0']), 'pull_request').parameters.required_approving_review_count, 0)
})

const PUSH_REVIEW_FIELDS = ['dismiss_stale_reviews_on_push', 'require_last_push_approval']

const pushReviews = (rules) => PUSH_REVIEW_FIELDS.map((field) => ruleOf(rules, 'pull_request').parameters[field])

const firstRunRules = (flags) => runWith(baseRoutes(), [REPO, ...flags]).writes.find((call) => call.path === `${BASE}/rulesets`).body.rules

test('a first run with approvals dismisses stale approvals and needs an approval of the last push', () => {
  assert.deepEqual(pushReviews(firstRunRules(['--approvals', '1'])), [true, true])
})

test('a first run with no approvals leaves the stale approval and last push settings off', () => {
  assert.deepEqual(pushReviews(firstRunRules(['--approvals', '0'])), [false, false])
})

test('a rerun with the reset flag and approvals turns on the stale approval and last push settings', () => {
  assert.deepEqual(pushReviews(rerunRules(['--reset', '--approvals', '2'])), [true, true])
})

test('a rerun with approvals keeps the stale approval and last push settings of the installed ruleset', () => {
  assert.deepEqual(pushReviews(rerunRules(['--approvals', '3'])), [false, false])
})

test('a dry run with the reset flag and approvals names the stale approval and last push settings that it turns on', () => {
  const { lines } = runWith(rerunRoutes([CUSTOM_CHECK]), [REPO, '--reset', '--approvals', '2', '--dry-run', '--verbose'])
  const line = lines.find((entry) => entry.startsWith('Changes the baseline ruleset: ')) ?? ''
  assert.deepEqual(PUSH_REVIEW_FIELDS.filter((field) => !line.includes(`pull_request.${field} (false -> true)`)), [], line)
})

test('a rerun with a check adds it to the installed checks', () => {
  assert.deepEqual(rerunChecks(rerunRules(['--check', 'Lint'])).sort(), [TITLE_CHECK, CUSTOM_CHECK, 'Lint'].sort())
})

test('a rerun keeps the app of an installed check', () => {
  const ruleset = installedRuleset([])
  const statusRule = { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: false, do_not_enforce_on_create: false, required_status_checks: [{ context: 'Deploy', integration_id: 999 }] } }
  const routes = { ...rerunRoutes([]), [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: { ...ruleset, rules: [...ruleset.rules, statusRule] } }
  const checks = ruleOf(rerunRules([], routes), 'required_status_checks').parameters.required_status_checks
  assert.deepEqual(checks.find((check) => check.context === 'Deploy'), { context: 'Deploy', integration_id: 999 })
})

test('a bare rerun drops the installed merge queue with a note when the repo can no longer have one', () => {
  const { writes, lines } = runWith(rerunRoutes([CUSTOM_CHECK], 'User'))
  assert.equal(ruleOf(rulesetWrite(writes).body.rules, 'merge_queue'), undefined)
  assert.ok(hasMergeQueueNote(lines))
})

const CUSTOM_QUEUE = { max_entries_to_merge: 2, check_response_timeout_minutes: 30, max_entries_to_build: 3 }

const customQueueRoutes = (queue) => {
  const ruleset = installedRuleset([TITLE_CHECK, CUSTOM_CHECK])
  const rules = ruleset.rules.map((rule) => (rule.type === 'merge_queue' ? { ...rule, parameters: { ...rule.parameters, ...queue } } : rule))
  return { ...rerunRoutes([CUSTOM_CHECK]), [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: { ...ruleset, rules } }
}

const queueParameters = (rules) => ruleOf(rules, 'merge_queue').parameters

const pickQueue = (parameters) => Object.fromEntries(Object.keys(CUSTOM_QUEUE).map((field) => [field, parameters[field]]))

const queueChangeLine = (lines) => lines.find((line) => line.startsWith('Changes the merge queue: '))

test('a rerun sets the merge method of the installed merge queue to squash and explains the conflict', () => {
  const { writes, lines } = runWith(customQueueRoutes({ merge_method: 'MERGE' }))
  assert.equal(queueParameters(rulesetWrite(writes).body.rules).merge_method, 'SQUASH')
  assert.ok(lines.some((line) => line.startsWith('The installed merge queue uses the merge method MERGE.')))
})

test('a rerun that changes the approvals leaves out an unsupported merge queue parameter and names it', () => {
  const routes = customQueueRoutes({ unknown_field: true })
  assert.equal('unknown_field' in queueParameters(rerunRules(['--approvals', '1'], routes)), false)
  assert.match(removalLine(runWith(routes, [REPO, '--approvals', '1', '--dry-run', '--verbose']).lines), /merge_queue\.unknown_field/)
})

test('a dry run names the merge method that the ruleset write changes', () => {
  const { lines } = runWith(customQueueRoutes({ merge_method: 'REBASE' }), [REPO, '--dry-run', '--verbose'])
  assert.equal(queueChangeLine(lines), 'Changes the merge queue: merge_queue.merge_method (REBASE -> SQUASH)')
})

test('a rerun with the reset and merge queue options sets the merge queue to the defaults', () => {
  const rules = rerunRules(['--reset', '--merge-queue'], customQueueRoutes(CUSTOM_QUEUE))
  assert.deepEqual(pickQueue(queueParameters(rules)), { max_entries_to_merge: 5, check_response_timeout_minutes: 60, max_entries_to_build: 5 })
})

test('a dry run with the reset and merge queue options names each merge queue parameter that changes', () => {
  const { lines } = runWith(customQueueRoutes(CUSTOM_QUEUE), [REPO, '--reset', '--merge-queue', '--dry-run', '--verbose'])
  assert.equal(
    queueChangeLine(lines),
    'Changes the merge queue: merge_queue.check_response_timeout_minutes (30 -> 60), merge_queue.max_entries_to_build (3 -> 5), merge_queue.max_entries_to_merge (2 -> 5)',
  )
})

test('a rerun that changes the approvals shows no merge queue change in the preview', () => {
  const { lines } = runWith(customQueueRoutes(CUSTOM_QUEUE), [REPO, '--approvals', '1', '--dry-run'])
  assert.equal(queueChangeLine(lines), undefined)
})

test('a bare rerun names an installed check that no workflow with a merge_group trigger defines', () => {
  const lines = runWith(rerunRoutes([CUSTOM_CHECK]), [REPO, '--dry-run']).lines
  assert.ok(warningLine(lines, QUEUE_WARNING).includes(`: ${CUSTOM_CHECK}.`))
})

const statusChecks = (writes) => {
  const ruleset = writes.find((call) => call.path === `${BASE}/rulesets`)
  return ruleset.body.rules.find((entry) => entry.type === 'required_status_checks').parameters.required_status_checks
}

test('requires a --check from the GitHub Actions app', () => {
  const { writes } = runWith(baseRoutes(), [REPO, '--check', 'Tests'])
  assert.deepEqual(statusChecks(writes), [{ context: 'Tests', integration_id: GITHUB_ACTIONS_APP_ID }])
})

test('requires an --app-check from the app that it names', () => {
  const { writes } = runWith(baseRoutes(), [REPO, '--app-check', '9876:Tests'])
  assert.deepEqual(statusChecks(writes), [{ context: 'Tests', integration_id: 9876 }])
})

test('requires the same check name from GitHub Actions and from an external app', () => {
  const { writes } = runWith(baseRoutes(), [REPO, '--check', 'Tests', '--app-check', '9876:Tests'])
  assert.deepEqual(statusChecks(writes), [
    { context: 'Tests', integration_id: GITHUB_ACTIONS_APP_ID },
    { context: 'Tests', integration_id: 9876 },
  ])
})

test('keeps each colon after the first in the name of an app check', () => {
  const { writes } = runWith(baseRoutes(), [REPO, '--app-check', '9876:ci: lint'])
  assert.deepEqual(statusChecks(writes), [{ context: 'ci: lint', integration_id: 9876 }])
})

test('rejects an app check with an unsupported provider before any request', () => {
  for (const value of ['circleci:Tests', 'actions:Tests', '0:Tests', '-1:Tests', '9876', '9876:', ':Tests']) {
    const { gh, calls } = fakeGh(baseRoutes())
    assert.throws(() => run([REPO, '--app-check', value], { gh, ...approving, log: () => {} }), /--app-check needs a GitHub App ID and a check name/, value)
    assert.deepEqual(calls, [], value)
  }
})

test('rejects an option in the place of an app check', () => {
  assert.throws(() => parseArgs([REPO, '--app-check', '--dry-run']), /--app-check needs a GitHub App ID and a check name/)
})

test('a dry run shows the app that must report each required check', () => {
  const { lines } = runWith(baseRoutes(), [REPO, '--check', 'Tests', '--app-check', '9876:Tests', '--dry-run'])
  assert.ok(lines.includes('Required checks: Tests from GitHub Actions (app 15368), Tests from app 9876'), lines.join('\n'))
})

test('does not name an app check in the merge_group warning', () => {
  const lines = queueLines(queueRoutes('on: [pull_request, merge_group]'), [REPO, '--merge-queue', '--check', 'Tests', '--app-check', '9876:Deploy', '--dry-run'])
  assert.equal(warningLine(lines, QUEUE_WARNING), undefined)
})

const withInstalledCheck = (check) => {
  const ruleset = installedRuleset([CUSTOM_CHECK])
  const rules = ruleset.rules.map((rule) =>
    rule.type === 'required_status_checks' ? { ...rule, parameters: { ...rule.parameters, required_status_checks: [...rule.parameters.required_status_checks, check] } } : rule,
  )
  return { ...rerunRoutes([CUSTOM_CHECK]), [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: { ...ruleset, rules } }
}

const rerunStatusChecks = (flags, routes) => ruleOf(rerunRules(flags, routes), 'required_status_checks').parameters.required_status_checks

test('a rerun with a check that the ruleset already requires from GitHub Actions adds no second entry', () => {
  const checks = rerunStatusChecks(['--check', CUSTOM_CHECK], rerunRoutes([CUSTOM_CHECK]))
  assert.deepEqual(checks.filter((check) => check.context === CUSTOM_CHECK), [{ context: CUSTOM_CHECK, integration_id: GITHUB_ACTIONS_APP_ID }])
})

test('a rerun with an app check that matches an installed check by name and app adds no second entry', () => {
  const checks = rerunStatusChecks(['--app-check', '999:Deploy'], withInstalledCheck({ context: 'Deploy', integration_id: 999 }))
  assert.deepEqual(checks.filter((check) => check.context === 'Deploy'), [{ context: 'Deploy', integration_id: 999 }])
})

test('a rerun with an app check requires an installed check name from one more app', () => {
  const checks = rerunStatusChecks(['--app-check', `9876:${CUSTOM_CHECK}`], rerunRoutes([CUSTOM_CHECK]))
  assert.deepEqual(checks.filter((check) => check.context === CUSTOM_CHECK), [
    { context: CUSTOM_CHECK, integration_id: GITHUB_ACTIONS_APP_ID },
    { context: CUSTOM_CHECK, integration_id: 9876 },
  ])
})

const requiredChecksPlanLine = (routes) => runWith(routes, [REPO, '--dry-run']).lines.find((line) => line.startsWith('Required checks: '))

test('a dry run shows the app of each installed check', () => {
  assert.ok(requiredChecksPlanLine(withInstalledCheck({ context: 'Deploy', integration_id: 999 })).includes('Deploy from app 999'))
})

test('a dry run says that any app can report an installed check with no app', () => {
  assert.ok(requiredChecksPlanLine(withInstalledCheck({ context: 'Deploy' })).includes('Deploy from any app'))
})

test('a rerun keeps an installed check with no app without an app', () => {
  const checks = rerunStatusChecks([], withInstalledCheck({ context: 'Deploy' }))
  assert.equal('integration_id' in checks.find((check) => check.context === 'Deploy'), false)
})

test('a bare rerun does not name an installed app check in the merge_group warning', () => {
  const lines = runWith(withInstalledCheck({ context: 'Deploy', integration_id: 999 }), [REPO, '--dry-run']).lines
  assert.ok(!warningLine(lines, QUEUE_WARNING).includes('Deploy'))
})

test('parses each repo setting to keep', () => {
  assert.deepEqual(parseArgs([REPO, '--keep', 'has_projects', '--keep', 'has_wiki']).keep, ['has_projects', 'has_wiki'])
})

test('keeps no repo setting by default', () => {
  assert.deepEqual(parseArgs([REPO]).keep, [])
})

test('rejects a kept setting that the command cannot keep and a keep option with no setting', () => {
  for (const argv of [[REPO, '--keep', 'allow_merge_commit'], [REPO, '--keep'], [REPO, '--keep', '--dry-run']]) {
    assert.throws(() => parseArgs(argv), /--keep needs one of: allow_rebase_merge, allow_squash_merge, has_projects, has_wiki/, argv.join(' '))
  }
})

const keepRoutes = () => ({ ...fullBaselineRoutes(), [`GET ${BASE}`]: { ...fullBaselineRepo(), has_projects: true } })

const repoSettingsWrites = (writes) => writes.filter((call) => call.method === 'PATCH' && call.path === BASE && 'has_wiki' in call.body)

test('a dry run names each kept setting with its current value', () => {
  const { lines } = runWith(keepRoutes(), [REPO, '--keep', 'has_projects', '--dry-run'])
  assert.ok(lines.includes('Kept by --keep: has_projects (true)'))
})

test('a dry run does not show a kept setting as a change', () => {
  const { lines } = runWith(keepRoutes(), [REPO, '--keep', 'has_projects', '--dry-run', '--verbose'])
  assert.equal(settingsLine(lines), `PATCH ${BASE}: no change (allow_squash_merge, allow_merge_commit, allow_rebase_merge, squash_merge_commit_title, squash_merge_commit_message, delete_branch_on_merge, has_wiki)`)
})

test('applies the other repo settings and leaves out the kept setting', () => {
  const routes = { ...keepRoutes(), [`GET ${BASE}`]: { ...fullBaselineRepo(), has_projects: true, has_wiki: true } }
  const [settings] = repoSettingsWrites(runWith(routes, [REPO, '--keep', 'has_projects']).writes)
  assert.equal(settings.body.has_wiki, false)
  assert.equal('has_projects' in settings.body, false)
})

test('a rerun with the same kept setting sends no repo settings request', () => {
  assert.deepEqual(repoSettingsWrites(runWith(keepRoutes(), [REPO, '--keep', 'has_projects']).writes), [])
})

test('the reset option still leaves out the kept setting', () => {
  const routes = { ...keepRoutes(), [`GET ${BASE}`]: { ...fullBaselineRepo(), has_projects: true, has_wiki: true } }
  const [settings] = repoSettingsWrites(runWith(routes, [REPO, '--keep', 'has_projects', '--reset']).writes)
  assert.equal('has_projects' in settings.body, false)
})

const KEEP_BOTH_MERGE_SETTINGS = ['--keep', 'allow_rebase_merge', '--keep', 'allow_squash_merge']
const REBASE_STOP = /allows rebase merge and does not allow squash merge[\s\S]*allow_rebase_merge: true -> false[\s\S]*--keep allow_rebase_merge/

const rebaseOnlyRepo = () => ({ ...fullBaselineRepo(), allow_squash_merge: false, allow_rebase_merge: true })

const rebaseOnlyRoutes = () => ({ ...fullBaselineRoutes(), [`GET ${BASE}`]: rebaseOnlyRepo() })

const stoppedWrites = (routes, argv, pattern) => {
  const { gh, calls } = fakeGh(routes)
  assert.throws(() => run(argv, { gh, ...approving, log: () => {} }), pattern)
  return calls.filter((call) => call.method !== 'GET')
}

const mergeMethodsOf = (ruleset) => ruleset.body.rules.find((rule) => rule.type === 'pull_request').parameters.allowed_merge_methods

const MERGE_SETTINGS = ['allow_squash_merge', 'allow_merge_commit', 'allow_rebase_merge']

const mergeSettingFields = (writes) =>
  writes.filter((call) => call.method === 'PATCH' && call.path === BASE).flatMap((call) => Object.keys(call.body).filter((field) => MERGE_SETTINGS.includes(field)))

test('the usage text names each setting that --keep accepts', () => {
  assert.deepEqual(KEEPABLE_SETTINGS.filter((setting) => !USAGE.includes(setting)), [])
})

test('parses each merge setting to keep', () => {
  assert.deepEqual(parseArgs([REPO, ...KEEP_BOTH_MERGE_SETTINGS]).keep, ['allow_rebase_merge', 'allow_squash_merge'])
})

test('a dry run on a rebase-only repo names the merge method change and stops', () => {
  assert.deepEqual(stoppedWrites(rebaseOnlyRoutes(), [REPO, '--dry-run'], REBASE_STOP), [])
})

test('a real run on a rebase-only repo stops before any write', () => {
  assert.deepEqual(stoppedWrites(rebaseOnlyRoutes(), [REPO], REBASE_STOP), [])
})

const rebaseStopMessage = (argv) => {
  const { gh } = fakeGh(rebaseOnlyRoutes())
  try {
    run(argv, { gh, ...approving, log: () => {} })
  } catch (error) {
    return error.message
  }
  assert.fail('the run did not stop')
}

test('the rebase-only stop message names both keep options to stay rebase-only', () => {
  assert.match(rebaseStopMessage([REPO, '--dry-run']), /To keep the repo rebase-only, run again with --keep allow_rebase_merge --keep allow_squash_merge\./)
})

test('the rebase-only stop message says that the rebase keep option alone also turns on squash merge', () => {
  assert.match(rebaseStopMessage([REPO, '--dry-run']), /With --keep allow_rebase_merge alone, the run also turns on squash merge\./)
})

test('a rebase-only repo with only squash merge kept still stops before any write', () => {
  assert.deepEqual(stoppedWrites(rebaseOnlyRoutes(), [REPO, '--keep', 'allow_squash_merge'], REBASE_STOP), [])
})

test('stops before any write when the kept settings leave no merge method', () => {
  const routes = { ...fullBaselineRoutes(), [`GET ${BASE}`]: { ...fullBaselineRepo(), allow_squash_merge: false, allow_merge_commit: true } }
  assert.deepEqual(stoppedWrites(routes, [REPO, '--keep', 'allow_squash_merge'], /leave no merge method/), [])
})

test('a rebase-only repo with both merge settings kept gets a rebase-only ruleset and no merge setting change', () => {
  const { writes } = runWith(rebaseOnlyRoutes(), [REPO, ...KEEP_BOTH_MERGE_SETTINGS])
  assert.deepEqual(mergeMethodsOf(rulesetWrite(writes)), ['rebase'])
  assert.deepEqual(mergeSettingFields(writes), [])
})

const rebaseOnlyNewRoutes = () => ({ ...baseRoutes(), [`GET ${BASE}`]: { ...baseRoutes()[`GET ${BASE}`], allow_squash_merge: false, allow_rebase_merge: true } })

const addedFile = (writes, path) => writes.find((call) => call.path === `${BASE}/git/trees`).body.tree.find((entry) => entry.path === path).content

test('a rebase-only repo with both merge settings kept gets an auto-merge workflow that rebases', () => {
  const workflow = addedFile(runWith(rebaseOnlyNewRoutes(), [REPO, ...KEEP_BOTH_MERGE_SETTINGS, '--check', 'CI']).writes, '.github/workflows/dependabot-auto-merge.yml')
  assert.match(workflow, /gh pr merge --auto --rebase "\$PR_URL"/)
  assert.doesNotMatch(workflow, /--squash/)
})

test('a rebase-only repo with both merge settings kept gets a contributing guide that describes rebase merge', () => {
  const guide = addedGuide(runWith(rebaseOnlyNewRoutes(), [REPO, ...KEEP_BOTH_MERGE_SETTINGS]).writes)
  assert.match(guide, /A rebase merge puts each commit of your branch on the default branch/)
  assert.doesNotMatch(guide, /squash/i)
})

test('a repo that allows squash merge gets an auto-merge workflow and a contributing guide that squash', () => {
  const { writes } = runWith(baseRoutes(), [REPO, '--check', 'CI'])
  assert.match(addedFile(writes, '.github/workflows/dependabot-auto-merge.yml'), /--auto --squash/)
  assert.match(addedGuide(writes), /A squash merge uses the PR title as the commit title/)
})

test('a rebase-only repo with only rebase merge kept gets squash merge and a squash and rebase ruleset', () => {
  const { writes } = runWith(rebaseOnlyRoutes(), [REPO, '--keep', 'allow_rebase_merge'])
  assert.deepEqual(mergeMethodsOf(rulesetWrite(writes)), ['squash', 'rebase'])
  assert.deepEqual(mergeSettingFields(writes), ['allow_squash_merge', 'allow_merge_commit'])
})

test('a repo that allows squash merge still turns off rebase merge with no kept setting', () => {
  const routes = { ...fullBaselineRoutes(), [`GET ${BASE}`]: { ...fullBaselineRepo(), allow_rebase_merge: true } }
  const { writes } = runWith(routes)
  assert.equal(repoSettingsWrites(writes)[0].body.allow_rebase_merge, false)
  assert.equal(rulesetWrite(writes), undefined)
})

const rebaseOnlyOrgRoutes = () => ({ ...fullBaselineRoutes(), [`GET ${BASE}`]: { ...rebaseOnlyRepo(), owner: { type: 'Organization' } } })

test('a rebase-only repo with both merge settings kept gets a merge queue that rebases', () => {
  const { writes } = runWith(rebaseOnlyOrgRoutes(), [REPO, ...KEEP_BOTH_MERGE_SETTINGS, '--merge-queue'])
  const queue = rulesetWrite(writes).body.rules.find((rule) => rule.type === 'merge_queue')
  assert.equal(queue.parameters.merge_method, 'REBASE')
})

test('a rebase-only repo with both merge settings kept names the installed squash queue method that it changes', () => {
  const routes = { ...customQueueRoutes({ merge_method: 'SQUASH' }), [`GET ${BASE}`]: rebaseOnlyOrgRoutes()[`GET ${BASE}`] }
  const { writes, lines } = runWith(routes, [REPO, ...KEEP_BOTH_MERGE_SETTINGS])
  assert.equal(queueParameters(rulesetWrite(writes).body.rules).merge_method, 'REBASE')
  assert.ok(lines.includes('The installed merge queue uses the merge method SQUASH. The baseline ruleset allows only these merge methods: rebase. The command sets the merge method to REBASE.'))
})

const rebaseOnlyRerunRoutes = () => ({
  ...rebaseOnlyRoutes(),
  [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: { ...fullBaselineRuleset(), ...rulesetBody({ checks: [{ context: TITLE_CHECK, appId: GITHUB_ACTIONS_APP_ID }], approvals: 0, mergeQueue: false, mergeMethods: ['rebase'] }) },
})

test('a rerun with both merge settings kept shows no change on each request', () => {
  const lines = runWith(rebaseOnlyRerunRoutes(), [REPO, ...KEEP_BOTH_MERGE_SETTINGS, '--dry-run']).lines.filter((line) => REQUEST_LINE.test(line))
  assert.deepEqual(lines.filter((line) => !NO_CHANGE_LINE.test(line)), [])
})

test('the plan names each kept merge setting and the merge methods of the ruleset', () => {
  const { lines } = runWith(rebaseOnlyRerunRoutes(), [REPO, ...KEEP_BOTH_MERGE_SETTINGS, '--dry-run'])
  assert.ok(lines.includes('Kept by --keep: allow_rebase_merge (true), allow_squash_merge (false)'))
  assert.ok(lines.includes('Merge methods of the baseline ruleset: rebase. They follow the merge settings that --keep keeps.'))
})

test('the plan names the merge methods that come from the baseline default apart from the kept ones', () => {
  const { lines } = runWith(rebaseOnlyRoutes(), [REPO, '--keep', 'allow_rebase_merge', '--dry-run'])
  assert.ok(lines.includes('Merge methods of the baseline ruleset: squash, rebase. Kept by --keep: rebase. From the baseline default: squash.'))
})

const APP_TITLE_CHECK = { context: TITLE_CHECK, integration_id: 9876 }

const protectedRuleset = ({ reviews = {} } = {}) => {
  const ruleset = installedRuleset([CUSTOM_CHECK])
  const rules = ruleset.rules.map((rule) => {
    if (rule.type === 'required_status_checks') return { ...rule, parameters: { ...rule.parameters, required_status_checks: [...rule.parameters.required_status_checks, APP_TITLE_CHECK] } }
    if (rule.type === 'pull_request') return { ...rule, parameters: { ...rule.parameters, ...reviews } }
    return rule
  })
  return { ...ruleset, rules: [...rules, { type: 'required_signatures' }] }
}

const protectedRoutes = (options) => ({ ...rerunRoutes([CUSTOM_CHECK]), [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: protectedRuleset(options) })

const removalLine = (lines) => lines.find((line) => line.startsWith('Removes from the baseline ruleset: '))

const additionLine = (lines) => lines.find((line) => line.startsWith('Adds to the baseline ruleset: '))

const ACTIONS_TITLE_CHECK = `check ${TITLE_CHECK} from GitHub Actions (app ${GITHUB_ACTIONS_APP_ID})`

const firstRunRoutes = () => ({
  ...fullBaselineRoutes(),
  [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: { id: BASELINE_RULESET_ID, source_type: 'Repository', ...rulesetBody({ checks: [], approvals: 0, mergeQueue: false }) },
})

test('a run after the merge of the baseline PR names the rule and the check that the ruleset write adds', () => {
  const { lines } = runWith(firstRunRoutes(), [REPO, '--dry-run'])
  assert.equal(additionLine(lines.map((line) => line.trim())), `Adds to the baseline ruleset: rule required_status_checks, ${ACTIONS_TITLE_CHECK}`)
})

test('a rerun with a new check names only the check that the ruleset write adds', () => {
  const { lines } = runWith(fullBaselineRoutes(), [REPO, '--check', CUSTOM_CHECK, '--dry-run', '--verbose'])
  assert.equal(additionLine(lines), `Adds to the baseline ruleset: check ${CUSTOM_CHECK} from GitHub Actions (app ${GITHUB_ACTIONS_APP_ID})`)
})

test('a rerun with more approvals names the approval count that the ruleset write raises', () => {
  const { lines } = runWith(fullBaselineRoutes(), [REPO, '--approvals', '1', '--dry-run', '--verbose'])
  assert.equal(additionLine(lines), 'Adds to the baseline ruleset: pull_request.required_approving_review_count (0 -> 1)')
})

test('a bare rerun on a repo with the full baseline names no addition', () => {
  assert.equal(additionLine(runWith(fullBaselineRoutes(), [REPO, '--dry-run', '--verbose']).lines), undefined)
})

test('a first run that creates the ruleset names no addition', () => {
  assert.equal(additionLine(runWith(baseRoutes(), [REPO, '--dry-run', '--verbose']).lines), undefined)
})

test('a bare rerun keeps a required check with the title check name from another app', () => {
  const checks = rerunStatusChecks([], protectedRoutes())
  assert.deepEqual(checks.filter((check) => check.context === TITLE_CHECK), [APP_TITLE_CHECK, { context: TITLE_CHECK, integration_id: GITHUB_ACTIONS_APP_ID }])
})

test('a bare rerun keeps the signed commits rule of the installed ruleset', () => {
  assert.deepEqual(ruleOf(rerunRules([], protectedRoutes()), 'required_signatures'), { type: 'required_signatures' })
})

test('a bare rerun keeps the approvals, checks and signed commits of the installed ruleset together', () => {
  const rules = rerunRules([], protectedRoutes())
  assert.equal(ruleOf(rules, 'pull_request').parameters.required_approving_review_count, 2)
  assert.ok(ruleOf(rules, 'required_signatures'))
  assert.deepEqual(rerunStatusChecks([], protectedRoutes()), [
    { context: CUSTOM_CHECK, integration_id: GITHUB_ACTIONS_APP_ID },
    APP_TITLE_CHECK,
    { context: TITLE_CHECK, integration_id: GITHUB_ACTIONS_APP_ID },
  ])
})

test('a bare rerun keeps each review setting that the installed ruleset turns on', () => {
  const reviews = { require_code_owner_review: true, dismiss_stale_reviews_on_push: true, require_last_push_approval: true }
  const parameters = ruleOf(rerunRules([], protectedRoutes({ reviews })), 'pull_request').parameters
  assert.deepEqual([parameters.require_code_owner_review, parameters.dismiss_stale_reviews_on_push, parameters.require_last_push_approval], [true, true, true])
})

test('a bare rerun keeps a review parameter that the command does not set', () => {
  const reviewers = [{ minimum_approvals: 1, file_patterns: ['*'], reviewer: { id: 5, type: 'Team' } }]
  const parameters = ruleOf(rerunRules([], protectedRoutes({ reviews: { required_reviewers: reviewers } })), 'pull_request').parameters
  assert.deepEqual(parameters.required_reviewers, reviewers)
})

test('a dry run shows no ruleset change when the installed ruleset has more protections than the baseline', () => {
  const ruleset = protectedRuleset()
  const titleRule = (rule) => rule.type === 'required_status_checks' ? { ...rule, parameters: { ...rule.parameters, required_status_checks: [...rule.parameters.required_status_checks, { context: TITLE_CHECK, integration_id: GITHUB_ACTIONS_APP_ID }] } } : rule
  const routes = { ...rerunRoutes([CUSTOM_CHECK]), [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: { ...ruleset, rules: ruleset.rules.map(titleRule) } }
  assert.equal(requestLine(routes, `${BASE}/rulesets/${BASELINE_RULESET_ID}`), `PUT ${BASE}/rulesets/${BASELINE_RULESET_ID}: no change`)
})

test('a bare rerun shows no removal in the preview', () => {
  const { lines } = runWith(protectedRoutes({ reviews: { require_code_owner_review: true } }), [REPO, '--dry-run'])
  assert.equal(removalLine(lines), undefined)
})

test('a rerun with the reset flag removes the signed commits rule, the other app check and the review settings', () => {
  const rules = rerunRules(['--reset'], protectedRoutes({ reviews: { require_code_owner_review: true } }))
  assert.equal(ruleOf(rules, 'required_signatures'), undefined)
  assert.deepEqual(rerunChecks(rules), [TITLE_CHECK])
  assert.equal(ruleOf(rules, 'pull_request').parameters.require_code_owner_review, false)
})

test('a dry run with the reset flag names each protection that the ruleset write removes', () => {
  const { lines } = runWith(protectedRoutes({ reviews: { require_code_owner_review: true } }), [REPO, '--reset', '--dry-run', '--verbose'])
  assert.equal(
    removalLine(lines),
    `Removes from the baseline ruleset: rule merge_queue, rule required_signatures, check ${CUSTOM_CHECK} from GitHub Actions (app ${GITHUB_ACTIONS_APP_ID}), check ${TITLE_CHECK} from app 9876, pull_request.required_approving_review_count (2 -> 0), pull_request.require_code_owner_review (true -> false)`,
  )
})

test('a dry run with the reset flag does not name a review field that GitHub fills with its default', () => {
  const reviews = { required_reviewers: [], require_extra_approval_for_unattributed_changes: true }
  const { lines } = runWith(protectedRoutes({ reviews }), [REPO, '--reset', '--dry-run', '--verbose'])
  assert.doesNotMatch(removalLine(lines), /required_reviewers|require_extra_approval_for_unattributed_changes/)
})

test('a dry run with the reset flag names the required reviewers that the ruleset write removes', () => {
  const reviewers = [{ minimum_approvals: 1, file_patterns: ['*'], reviewer: { id: 5, type: 'Team' } }]
  const { lines } = runWith(protectedRoutes({ reviews: { required_reviewers: reviewers } }), [REPO, '--reset', '--dry-run', '--verbose'])
  assert.match(removalLine(lines), /pull_request\.required_reviewers/)
})

const resetDryRunRemovals = (reviews) => removalLine(runWith(protectedRoutes({ reviews }), [REPO, '--reset', '--dry-run', '--verbose']).lines)

test('a dry run with the reset flag does not name a turned-off dismissal restriction', () => {
  assert.doesNotMatch(resetDryRunRemovals({ dismissal_restriction: { enabled: false, allowed_actors: [] } }), /dismissal_restriction/)
})

test('a dry run with the reset flag does not name a review field whose nested values are all empty', () => {
  assert.doesNotMatch(resetDryRunRemovals({ dismissal_restriction: { enabled: false, allowed_actors: [], options: { limit: 0, actors: {} } } }), /dismissal_restriction/)
})

test('a dry run with the reset flag names a turned-on dismissal restriction with no actors', () => {
  assert.match(resetDryRunRemovals({ dismissal_restriction: { enabled: true, allowed_actors: [] } }), /pull_request\.dismissal_restriction/)
})

test('a dry run with the reset flag names a dismissal restriction that lists actors', () => {
  const dismissal = { enabled: false, allowed_actors: [{ actor_id: 5, actor_type: 'Team' }] }
  assert.match(resetDryRunRemovals({ dismissal_restriction: dismissal }), /pull_request\.dismissal_restriction/)
})

const LIVE_REVIEW_PARAMETERS = {
  required_approving_review_count: 0,
  dismiss_stale_reviews_on_push: false,
  required_reviewers: [],
  require_code_owner_review: false,
  dismissal_restriction: { enabled: false, allowed_actors: [] },
  require_last_push_approval: false,
  required_review_thread_resolution: true,
  require_extra_approval_for_unattributed_changes: true,
  allowed_merge_methods: ['squash'],
}

const liveCheckParameters = (strict) => ({
  strict_required_status_checks_policy: strict,
  do_not_enforce_on_create: false,
  required_status_checks: [
    { context: TITLE_CHECK, integration_id: GITHUB_ACTIONS_APP_ID },
    { context: CUSTOM_CHECK, integration_id: GITHUB_ACTIONS_APP_ID },
  ],
})

const liveRuleset = (strict) => {
  const ruleset = installedRuleset([CUSTOM_CHECK])
  const rules = ruleset.rules.map((rule) => {
    if (rule.type === 'pull_request') return { ...rule, parameters: LIVE_REVIEW_PARAMETERS }
    if (rule.type === 'required_status_checks') return { ...rule, parameters: liveCheckParameters(strict) }
    return rule
  })
  return { ...ruleset, rules }
}

const liveResetRemovals = (strict) => {
  const routes = { ...rerunRoutes([CUSTOM_CHECK]), [`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`]: liveRuleset(strict) }
  return removalLine(runWith(routes, [REPO, '--reset', '--dry-run', '--verbose']).lines) ?? ''
}

test('a dry run with the reset flag names no rule field of a live ruleset with the up-to-date setting off', () => {
  assert.doesNotMatch(liveResetRemovals(false), /pull_request\.|required_status_checks\./)
})

test('a dry run with the reset flag names only the up-to-date setting of a live ruleset that has it on', () => {
  const fields = liveResetRemovals(true).match(/(pull_request|required_status_checks)\.\w+/g)
  assert.deepEqual(fields, ['required_status_checks.strict_required_status_checks_policy'])
})

const RELEASE_BRANCHES = 'refs/heads/release/*'
const RULESET_PATH = `${BASE}/rulesets/${BASELINE_RULESET_ID}`

const scopedRoutes = (include, exclude = []) => ({
  ...fullBaselineRoutes(),
  [`GET ${RULESET_PATH}`]: { ...fullBaselineRuleset(), conditions: { ref_name: { include, exclude } } },
})

const withoutTitleCheck = (routes) => {
  const ruleset = routes[`GET ${RULESET_PATH}`]
  return { ...routes, [`GET ${RULESET_PATH}`]: { ...ruleset, rules: rulesetBody({ checks: [], approvals: 0, mergeQueue: false }).rules } }
}

const sentConditions = (routes, flags = []) => rulesetWrite(runWith(routes, [REPO, ...flags]).writes).body.conditions

test('a bare rerun keeps the default branch and release branch patterns of the installed ruleset', () => {
  const routes = withoutTitleCheck(scopedRoutes(['~DEFAULT_BRANCH', RELEASE_BRANCHES]))
  assert.deepEqual(sentConditions(routes), { ref_name: { include: ['~DEFAULT_BRANCH', RELEASE_BRANCHES], exclude: [] } })
})

test('a bare rerun keeps the exclude patterns of the installed ruleset', () => {
  const routes = withoutTitleCheck(scopedRoutes(['~ALL'], ['refs/heads/legacy/*']))
  assert.deepEqual(sentConditions(routes), { ref_name: { include: ['~ALL'], exclude: ['refs/heads/legacy/*'] } })
})

test('a dry run shows no ruleset change when the installed ruleset has more branch patterns', () => {
  const routes = scopedRoutes(['~DEFAULT_BRANCH', RELEASE_BRANCHES], ['refs/heads/legacy/*'])
  assert.equal(requestLine(routes, RULESET_PATH), `PUT ${RULESET_PATH}: no change`)
})

test('a bare rerun keeps an include pattern that matches the default branch with a wildcard', () => {
  const routes = withoutTitleCheck(scopedRoutes(['refs/heads/*']))
  assert.deepEqual(sentConditions(routes).ref_name.include, ['refs/heads/*'])
})

const scopeConflicts = [
  ['excludes the default branch', ['~ALL'], ['refs/heads/main'], /refs\/heads\/main/],
  ['excludes the default branch with a wildcard', ['~DEFAULT_BRANCH'], ['refs/heads/ma?n'], /refs\/heads\/ma\?n/],
  ['has no include pattern that matches the default branch', [RELEASE_BRANCHES], [], /refs\/heads\/release\/\*/],
  ['has a pattern with a character class', ['refs/heads/[mr]ain'], [], /refs\/heads\/\[mr\]ain/],
]

for (const [reason, include, exclude, pattern] of scopeConflicts) {
  test(`stops before any write and names the patterns when the installed ruleset ${reason}`, () => {
    const { gh, calls } = fakeGh(scopedRoutes(include, exclude))
    assert.throws(() => run([REPO], { gh, ...approving, log: () => {} }), (error) => pattern.test(error.message) && /does not cover the default branch main/.test(error.message))
    assert.deepEqual(calls.filter((call) => call.method !== 'GET'), [])
  })
}

test('a dry run also stops when the installed ruleset does not cover the default branch', () => {
  assert.throws(() => runWith(scopedRoutes([RELEASE_BRANCHES]), [REPO, '--dry-run']), /does not cover the default branch main/)
})

test('a star pattern does not match a default branch name that has a slash', () => {
  const routes = { ...scopedRoutes(['refs/heads/*']), [`GET ${BASE}`]: { ...fullBaselineRepo(), default_branch: 'team/main' }, ...absentRoutes('team/main') }
  routes[`GET ${BASE}/git/ref/heads/team/main`] = { object: { sha: 'head-sha' } }
  assert.throws(() => runWith(routes, [REPO, '--dry-run']), /does not cover the default branch team\/main/)
})

test('a double star pattern does not match a default branch name that has a slash', () => {
  const routes = { ...scopedRoutes(['refs/heads/**']), [`GET ${BASE}`]: { ...fullBaselineRepo(), default_branch: 'team/main' }, ...absentRoutes('team/main') }
  routes[`GET ${BASE}/git/ref/heads/team/main`] = { object: { sha: 'head-sha' } }
  assert.throws(() => runWith(routes, [REPO, '--dry-run']), /does not cover the default branch team\/main/)
})

test('a double star directory pattern matches a default branch name that has slashes', () => {
  for (const pattern of ['refs/heads/**/*', 'refs/heads/**/main']) {
    const routes = { ...scopedRoutes([pattern]), [`GET ${BASE}`]: { ...fullBaselineRepo(), default_branch: 'team/sub/main' }, ...absentRoutes('team/sub/main') }
    routes[`GET ${BASE}/git/ref/heads/team/sub/main`] = { object: { sha: 'head-sha' } }
    assert.doesNotThrow(() => runWith(routes, [REPO, '--dry-run']), pattern)
  }
})

test('a rerun with the reset flag sets the branch patterns to the default branch only', () => {
  const routes = scopedRoutes([RELEASE_BRANCHES], ['refs/heads/main'])
  assert.deepEqual(sentConditions(routes, ['--reset']), { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } })
})

test('a dry run with the reset flag names each branch pattern that the ruleset write removes', () => {
  const { lines } = runWith(scopedRoutes(['~DEFAULT_BRANCH', RELEASE_BRANCHES], ['refs/heads/legacy/*']), [REPO, '--reset', '--dry-run', '--verbose'])
  assert.equal(removalLine(lines), `Removes from the baseline ruleset: include ${RELEASE_BRANCHES}, exclude refs/heads/legacy/*`)
})

test('a new baseline ruleset protects only the default branch', () => {
  const ruleset = runWith(baseRoutes()).writes.find((call) => call.method === 'POST' && call.path === `${BASE}/rulesets`)
  assert.deepEqual(ruleset.body.conditions, { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } })
})

const rerunWithInstalled = (routes) => {
  const write = rulesetWrite(runWith(routes).writes)
  return { write, next: { ...routes, [`GET ${RULESET_PATH}`]: { ...routes[`GET ${RULESET_PATH}`], ...write.body } } }
}

test('two bare reruns in a row send the same branch patterns and then no ruleset write', () => {
  const { write, next } = rerunWithInstalled(withoutTitleCheck(scopedRoutes(['~DEFAULT_BRANCH', RELEASE_BRANCHES], ['refs/heads/legacy/*'])))
  assert.deepEqual(write.body.conditions, { ref_name: { include: ['~DEFAULT_BRANCH', RELEASE_BRANCHES], exclude: ['refs/heads/legacy/*'] } })
  assert.equal(rulesetWrite(runWith(next).writes), undefined)
})

test('the ruleset request of a real run equals the request that the preview shows', () => {
  const routes = withoutTitleCheck(scopedRoutes(['~DEFAULT_BRANCH', RELEASE_BRANCHES], ['refs/heads/legacy/*']))
  const preview = rulesetBlock(runWith(routes, [REPO, '--dry-run', '--verbose']).lines, RULESET_PATH)
  const { method, path, body } = rulesetWrite(runWith(routes).writes)
  assert.deepEqual(preview, rulesetLines({ method, path, body }))
})

test('a rerun preserves custom merge queue parameters', () => {
  const routes = rerunRoutes([TITLE_CHECK, CUSTOM_CHECK])
  const queue = ruleOf(routes[`GET ${BASE}/rulesets/${BASELINE_RULESET_ID}`].rules, 'merge_queue')
  const parameters = { ...queue.parameters, max_entries_to_merge: 2, check_response_timeout_minutes: 30, max_entries_to_build: 3 }
  queue.parameters = parameters

  assert.equal(rulesetWrite(runWith(routes).writes), undefined)
  assert.deepEqual(ruleOf(rerunRules(['--approvals', '3'], routes), 'merge_queue').parameters, parameters)
})

const TEAM_BYPASS = { actor_id: 5, actor_type: 'Team', bypass_mode: 'always' }
const DEPLOY_KEY_BYPASS = { actor_id: null, actor_type: 'DeployKey', bypass_mode: 'always' }
const KEPT_POLICY_LINE = 'Kept from the baseline ruleset: '
const ENFORCEMENT_CHANGE_LINE = 'Changes the baseline ruleset: '

const policyRoutes = ({ bypass = [TEAM_BYPASS, DEPLOY_KEY_BYPASS], enforcement = 'active' } = {}, extra = {}) => ({
  ...fullBaselineRoutes(),
  [`GET ${BASE}/rulesets`]: [listedRuleset(BASELINE_RULESET_ID, 'baseline', { enforcement })],
  [`GET ${RULESET_PATH}`]: { ...fullBaselineRuleset(), bypass_actors: bypass, enforcement, current_user_can_bypass: 'never' },
  ...extra,
})

const sentRuleset = (routes, flags = []) => rulesetWrite(runWith(routes, [REPO, ...flags]).writes).body

test('a rerun keeps the bypass actors of the installed ruleset', () => {
  assert.deepEqual(sentRuleset(policyRoutes(), ['--approvals', '1']).bypass_actors, [TEAM_BYPASS, DEPLOY_KEY_BYPASS])
})

test('a rerun keeps the installed enforcement evaluate or disabled', () => {
  for (const enforcement of ['evaluate', 'disabled']) {
    assert.equal(sentRuleset(disallowingAutoMerge(policyRoutes({ enforcement })), ['--approvals', '1']).enforcement, enforcement)
  }
})

test('a dry run shows no change on the ruleset when the installed ruleset has bypass actors and evaluate enforcement', () => {
  assert.equal(requestLine(policyRoutes({ enforcement: 'evaluate' }), RULESET_PATH), `PUT ${RULESET_PATH}: no change`)
})

test('a real run sends no ruleset write when the installed ruleset has bypass actors and evaluate enforcement', () => {
  assert.equal(rulesetWrite(runWith(disallowingAutoMerge(policyRoutes({ enforcement: 'evaluate' }))).writes), undefined)
})

test('an evaluation-only or disabled ruleset does not count as an enforced auto-merge check', () => {
  for (const enforcement of ['evaluate', 'disabled']) {
    const routes = allowingAutoMerge(policyRoutes({ enforcement }))
    const { lines } = runWith(routes, [REPO, '--dry-run'])
    assert.ok(lines.some((line) => UNGATED_NOTE.test(line)), enforcement)
  }
})

test('classic branch protection still gates auto-merge when the baseline ruleset is not active', () => {
  const routes = allowingAutoMerge(withClassicProtection(policyRoutes({ enforcement: 'evaluate' }), classicChecks()))
  const { lines } = runWith(routes, [REPO, '--dry-run'])
  assert.equal(lines.some((line) => UNGATED_NOTE.test(line)), false)
})

test('a dry run shows the bypass actors and the enforcement that a rerun keeps', () => {
  const { lines } = runWith(policyRoutes({ enforcement: 'evaluate' }), [REPO, '--dry-run'])
  assert.equal(lines.find((line) => line.startsWith(KEPT_POLICY_LINE)), `${KEPT_POLICY_LINE}enforcement evaluate, bypass actors Team 5 (always), DeployKey (always)`)
})

test('a dry run says that a rerun keeps no bypass actor when the installed ruleset has none', () => {
  const { lines } = runWith(policyRoutes({ bypass: [] }), [REPO, '--dry-run'])
  assert.equal(lines.find((line) => line.startsWith(KEPT_POLICY_LINE)), `${KEPT_POLICY_LINE}enforcement active, bypass actors none`)
})

test('a dry run with the reset flag does not show the kept bypass actors and enforcement', () => {
  const { lines } = runWith(policyRoutes(), [REPO, '--reset', '--dry-run'])
  assert.equal(lines.some((line) => line.startsWith(KEPT_POLICY_LINE)), false)
})

test('a rerun with the reset flag sends no bypass actor and active enforcement', () => {
  const body = sentRuleset(policyRoutes({ enforcement: 'evaluate' }), ['--reset'])
  assert.deepEqual([body.bypass_actors, body.enforcement], [[], 'active'])
})

test('a dry run with the reset flag names each bypass actor that the ruleset write removes', () => {
  const { lines } = runWith(policyRoutes(), [REPO, '--reset', '--dry-run', '--verbose'])
  assert.equal(removalLine(lines), 'Removes from the baseline ruleset: bypass actor Team 5 (always), bypass actor DeployKey (always)')
})

test('a dry run with the reset flag names the enforcement that the ruleset write changes', () => {
  const { lines } = runWith(policyRoutes({ bypass: [], enforcement: 'disabled' }), [REPO, '--reset', '--dry-run', '--verbose'])
  assert.equal(lines.find((line) => line.startsWith(ENFORCEMENT_CHANGE_LINE)), `${ENFORCEMENT_CHANGE_LINE}enforcement (disabled -> active)`)
})

test('a first run sends no bypass actor and active enforcement', () => {
  const body = runWith(baseRoutes()).writes.find((call) => call.method === 'POST' && call.path === `${BASE}/rulesets`).body
  assert.deepEqual([body.bypass_actors, body.enforcement], [[], 'active'])
})

test('a first run shows no kept bypass actors and enforcement', () => {
  assert.equal(runWith(baseRoutes(), [REPO, '--dry-run']).lines.some((line) => line.startsWith(KEPT_POLICY_LINE)), false)
})

test('a dry run and a real run send the same ruleset request when the installed ruleset has bypass actors', () => {
  const routes = disallowingAutoMerge(policyRoutes({ enforcement: 'evaluate' }))
  for (const flags of [['--approvals', '1'], ['--reset']]) {
    const preview = rulesetBlock(runWith(routes, [REPO, ...flags, '--dry-run', '--verbose']).lines, RULESET_PATH)
    assert.deepEqual(preview, rulesetLines({ method: 'PUT', path: RULESET_PATH, body: sentRuleset(routes, flags) }), flags[0])
  }
})

const PUSHING_WORKFLOW = 'permissions:\n  contents: write\nsteps:\n  - run: git push\n'

const pushWarningWith = (policy) => {
  const routes = withWorkflow(PUSHING_WORKFLOW, policyRoutes(policy))
  return warningLine(runWith(routes, [REPO, '--dry-run', '--verbose']).lines, PUSH_WARNING)
}

test('the push warning names the bypass actors when the installed ruleset keeps them', () => {
  const warning = pushWarningWith({})
  assert.doesNotMatch(warning, /has no bypass/)
  assert.match(warning, /bypass actors of the baseline ruleset: Team 5 \(always\), DeployKey \(always\)/)
})

test('the push warning says the ruleset has no bypass when the installed ruleset has no bypass actor', () => {
  assert.match(pushWarningWith({ bypass: [] }), /has no bypass/)
})

test('gives no push warning when the installed ruleset does not enforce its rules', () => {
  for (const enforcement of ['evaluate', 'disabled']) assert.equal(pushWarningWith({ enforcement }), undefined, enforcement)
})

test('the push warning says the ruleset has no bypass when the reset flag removes the bypass actors', () => {
  const routes = withWorkflow(PUSHING_WORKFLOW, policyRoutes())
  assert.match(warningLine(runWith(routes, [REPO, '--reset', '--dry-run']).lines, PUSH_WARNING), /has no bypass/)
})

const runAsking = (routes, argv, { interactive = true, answer = 'y' } = {}) => {
  const { gh, calls } = fakeGh(routes)
  const lines = []
  const questions = []
  const ask = (question) => {
    questions.push(question)
    return answer
  }
  const outcome = { lines, questions, writes: () => writesOf(calls) }
  try {
    run(argv, { gh, log: (line) => lines.push(line), interactive, ask })
    return outcome
  } catch (error) {
    return { ...outcome, error }
  }
}

test('a real run asks to apply the number of changes to the repo', () => {
  const { questions, writes } = runAsking(baseRoutes(), [REPO])
  const changes = writes().length
  assert.ok(changes > 0)
  assert.match(questions[0], /^Apply these \d+ changes to octo\/app\? \[y\/N\]$/)
})

test('a real run counts the baseline PR as one change in the question', () => {
  const routes = fullBaselineRoutes()
  routes[`GET ${BASE}/contents/SECURITY.md?ref=main`] = null
  const { questions } = runAsking(routes, [REPO])
  assert.deepEqual(questions, ['Apply this 1 change to octo/app? [y/N]'])
})

test('the last line of a real run with one change gives the change in the singular', () => {
  const routes = fullBaselineRoutes()
  routes[`GET ${BASE}/contents/SECURITY.md?ref=main`] = null
  const { lines } = runAsking(routes, [REPO])
  assert.equal(lines.at(-1), `Applied 1 change to ${REPO}.`)
})

test('a real run sends the writes only when the answer is y or yes in any case', () => {
  for (const answer of ['y', 'Y', 'yes', 'YES', 'Yes', ' yes ']) assert.ok(runAsking(baseRoutes(), [REPO], { answer }).writes().length > 0, answer)
  for (const answer of ['', 'n', 'no', 'yep', 'q', null]) {
    const { writes, error } = runAsking(baseRoutes(), [REPO], { answer })
    assert.deepEqual([writes(), error?.message], [[], 'The command made no change.'], String(answer))
  }
})

test('a real run with --yes sends the writes and does not ask', () => {
  const { questions, writes } = runAsking(baseRoutes(), [REPO, '--yes'], { interactive: false })
  assert.deepEqual([questions, writes().length > 0], [[], true])
})

test('a real run with no terminal and no --yes stops before any write and names --yes', () => {
  const { questions, writes, error } = runAsking(baseRoutes(), [REPO], { interactive: false })
  assert.deepEqual([questions, writes()], [[], []])
  assert.match(error.message, /--yes/)
})

test('a dry run does not ask', () => {
  assert.deepEqual(runAsking(baseRoutes(), [REPO, '--dry-run']).questions, [])
})

test('a compare run does not ask', () => {
  assert.deepEqual(runAsking(baseRoutes(), [REPO, '--compare']).questions, [])
})

test('a real run with no change does not ask and says that the repo matches the baseline', () => {
  const { questions, lines, error } = runAsking(fullBaselineRoutes(), [REPO], { interactive: false })
  assert.deepEqual([questions, error], [[], undefined])
  assert.equal(lines.at(-1), 'octo/app already matches the baseline. The command made no change.')
})

test('parses the yes flag', () => {
  assert.equal(parseArgs([REPO, '--yes']).yes, true)
})

test('parses actions as a kept setting', () => {
  assert.deepEqual(parseArgs([REPO, '--keep', 'actions']).keep, ['actions'])
})

test('a run with --keep actions sends neither action lock write', () => {
  const { writes } = runWith(baseRoutes(), [REPO, '--keep', 'actions'])
  assert.deepEqual(writes.filter((call) => [ACTIONS_LOCK, SELECTED_ACTIONS].includes(call.path)), [])
})

test('a run with --keep actions still sends the workflow token permissions write', () => {
  const { writes } = runWith(baseRoutes(), [REPO, '--keep', 'actions'])
  assert.ok(writes.some((call) => call.path === `${BASE}/actions/permissions/workflow`))
})

test('a dry run with --keep actions names the kept Actions permissions', () => {
  const { lines } = runWith(baseRoutes(), [REPO, '--keep', 'actions', '--dry-run'])
  assert.ok(lines.includes('Kept by --keep: actions (the Actions permissions, with no action lock)'), lines.join('\n'))
})

test('a dry run with --keep actions shows no action lock write', () => {
  const { lines } = runWith(baseRoutes(), [REPO, '--keep', 'actions', '--dry-run'])
  assert.equal(lines.some((line) => line.startsWith(`PUT ${ACTIONS_LOCK} `) || line.startsWith(`PUT ${SELECTED_ACTIONS}`)), false)
})

test('a dry run ends with a line that says that it made no change', () => {
  for (const routes of [baseRoutes(), fullBaselineRoutes()]) assert.equal(runWith(routes, [REPO, '--dry-run']).lines.at(-1), 'Dry run: the command made no change.')
})

test('the last line of a real run gives the number of changes that it applied', () => {
  const { questions, lines } = runAsking(baseRoutes(), [REPO])
  const total = /these (\d+) changes/.exec(questions[0])[1]
  assert.equal(lines.at(-1), `Applied ${total} changes to ${REPO}.`)
})

const firstRunRuleset = () => runWith(baseRoutes(), [REPO, '--check', 'Tests', '--approvals', '1', '--dry-run', '--verbose']).lines

test('a dry run shows the ruleset write as a list and not as JSON', () => {
  const lines = firstRunRuleset()
  assert.equal(lines.some((line) => line.startsWith(`POST ${BASE}/rulesets {`)), false)
  assert.ok(lines.includes(`POST ${BASE}/rulesets: create the baseline ruleset`), lines.join('\n'))
})

test('the ruleset list gives the enforcement, the bypass actors and the branches', () => {
  const lines = firstRunRuleset()
  for (const line of ['  enforcement: active', '  bypass actors: none', '  branches: include ~DEFAULT_BRANCH, exclude none']) assert.ok(lines.includes(line), line)
})

test('the ruleset list gives each rule, the approvals, the merge methods and the required checks', () => {
  const lines = firstRunRuleset()
  for (const line of [
    '  rule deletion',
    '  rule non_fast_forward',
    '  rule required_linear_history',
    '  rule pull_request: approvals 1, merge methods squash, dismiss_stale_reviews_on_push true, require_last_push_approval true, require_code_owner_review false, required_review_thread_resolution true',
    '  rule required_status_checks: checks Tests from GitHub Actions (app 15368), strict_required_status_checks_policy false, do_not_enforce_on_create false',
  ])
    assert.ok(lines.includes(line), `${line}\n---\n${lines.join('\n')}`)
})

test('the ruleset list names each bypass actor', () => {
  assert.deepEqual(rulesetLines({ method: 'PUT', path: RULESET_PATH, body: { ...rulesetBody({ checks: [], approvals: 0 }), bypass_actors: [TEAM_BYPASS] } })[2], `  bypass actors: ${TEAM_BYPASS.actor_type} ${TEAM_BYPASS.actor_id} (${TEAM_BYPASS.bypass_mode})`)
})

const PLAN_HEADINGS = ['Changes:', 'No change:', 'Warnings:', 'Notes:']

const headingOf = (lines, wanted) => {
  const index = lines.findIndex((line) => wanted.test(line))
  assert.ok(index >= 0, `${wanted}\n---\n${lines.join('\n')}`)
  return lines.slice(0, index).findLast((line) => PLAN_HEADINGS.includes(line))
}

test('a dry run puts each change under the Changes heading', () => {
  const lines = runWith(baseRoutes(), [REPO, '--dry-run', '--verbose']).lines
  for (const pattern of [/^Add in a PR: /, /^PATCH repos\/octo\/app: allow_squash_merge/, /^POST repos\/octo\/app\/rulesets: /]) assert.equal(headingOf(lines, pattern), 'Changes:', String(pattern))
})

test('a dry run puts each request with no change under the No change heading', () => {
  const lines = runWith(fullBaselineRoutes(), [REPO, '--dry-run', '--verbose']).lines
  assert.equal(headingOf(lines, /: no change$/), 'No change:')
  assert.equal(headingOf(lines, /^The repo has every template file\.$/), 'No change:')
})

test('a dry run puts a workflow warning under the Warnings heading', () => {
  const lines = runWith(withWorkflow('on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n'), [REPO, '--dry-run']).lines
  assert.equal(headingOf(lines, /no permissions: block/), 'Warnings:')
})

test('a dry run puts a note under the Notes heading', () => {
  const lines = runWith(baseRoutes(), [REPO, '--dry-run']).lines
  assert.equal(headingOf(lines, /^After the run, Dependabot can open one security PR/), 'Notes:')
})

test('a dry run gives each heading in the order changes, no change, warnings, notes', () => {
  const lines = runWith(withWorkflow('on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n'), [REPO, '--dry-run', '--verbose']).lines
  const found = lines.filter((line) => PLAN_HEADINGS.includes(line))
  assert.deepEqual(found, ['Changes:', 'Warnings:', 'Notes:'])
})

const SCOPES_HEADER = 'x-oauth-scopes'
const withScopes = (scopes, routes = baseRoutes()) => ({ ...routes, 'HEADERS GET user': scopes === undefined ? {} : { [SCOPES_HEADER]: scopes } })
const scopeReads = (calls) => calls.filter((call) => call.method === 'GET' && call.path === 'user' && call.include)

test('a real run stops before any write when the PR adds a workflow and the gh token has no workflow scope', () => {
  const { writes, error } = runAsking(withScopes('repo, read:org'), [REPO, '--yes'])
  assert.deepEqual(writes(), [])
  assert.match(error.message, /workflow scope.*gh auth refresh -s workflow/s)
})

test('a dry run warns when the PR adds a workflow and the gh token has no workflow scope', () => {
  const lines = runWith(withScopes('repo'), [REPO, '--dry-run']).lines
  assert.equal(headingOf(lines, /workflow scope/), 'Warnings:')
})

test('a real run goes on when the gh token has the workflow scope', () => {
  assert.ok(runAsking(withScopes('repo, workflow'), [REPO, '--yes']).writes().length > 0)
})

test('a real run goes on when the gh token gives no scopes header, as a fine-grained token does', () => {
  assert.ok(runAsking(withScopes(undefined), [REPO, '--yes']).writes().length > 0)
})

test('a run does not read the token scopes when the PR adds no workflow', () => {
  const routes = fullBaselineRoutes()
  routes[`GET ${BASE}/contents/SECURITY.md?ref=main`] = null
  const { calls } = runWith(routes, [REPO, '--dry-run'])
  assert.deepEqual(scopeReads(calls), [])
})

const NUMBERED = /^ {2}(\d+)\. /
const numberedLines = (lines) => lines.filter((line) => NUMBERED.test(line))
const CHANGES_HEADING = `Changes to ${REPO}:`

test('a dry run lists each change as a numbered line under a heading that names the repo', () => {
  const { lines } = runWith(baseRoutes(), [REPO, '--dry-run'])
  assert.ok(lines.includes(CHANGES_HEADING), lines.join('\n'))
  const numbers = numberedLines(lines).map((line) => Number(line.match(NUMBERED)[1]))
  assert.deepEqual(numbers, numbers.map((_, index) => index + 1))
})

test('the question gives the same number of changes as the numbered list', () => {
  const questions = []
  const { gh } = fakeGh(baseRoutes())
  const lines = []
  run([REPO], { gh, interactive: true, ask: (question) => (questions.push(question), 'y'), log: (line) => lines.push(line) })
  const count = Number(questions[0].match(/Apply these (\d+) changes/)[1])
  assert.equal(numberedLines(lines).length, count)
})

test('the changes come after the notes and the warnings', () => {
  const { lines } = runWith(withActionsOff(baseRoutes()), [REPO, '--dry-run'])
  const changes = lines.indexOf(CHANGES_HEADING)
  assert.ok(changes > lines.indexOf('Notes:') && changes > lines.indexOf('Warnings:'), lines.join('\n'))
})

test('a dry run gives the requests with no change as one count line', () => {
  const { lines } = runWith(fullBaselineRoutes(), [REPO, '--dry-run'])
  assert.ok(lines.some((line) => /^No change: \d+ requests already match the baseline\. Run with --verbose to list them\.$/.test(line)), lines.join('\n'))
  assert.equal(lines.some((line) => NO_CHANGE_LINE.test(line)), false)
})

test('a dry run with --verbose gives each request line', () => {
  const { lines } = runWith(fullBaselineRoutes(), [REPO, '--dry-run', '--verbose'])
  assert.ok(lines.includes('No change:'))
  assert.ok(lines.some((line) => NO_CHANGE_LINE.test(line)))
})

test('a dry run names the auto-merge write as a plain change', () => {
  const { lines } = runWith(withTitleWorkflow(TITLE_JOB), [REPO, '--dry-run'])
  assert.ok(numberedLines(lines).some((line) => line.endsWith('. Turn on auto-merge')), lines.join('\n'))
})

test('a dry run on a private repo gives one note for the skipped security features', () => {
  const routes = { ...baseRoutes(), [`GET ${BASE}`]: { default_branch: 'main', visibility: 'private', permissions: { admin: true } } }
  const { lines } = runWith(routes, [REPO, '--dry-run'])
  assert.equal(lines.filter((line) => line.startsWith('Skipped on a private repo:')).length, 1, lines.join('\n'))
  assert.equal(lines.some((line) => line.startsWith('The command skips')), false)
})
