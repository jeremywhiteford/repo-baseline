import assert from 'node:assert/strict'
import { test } from 'node:test'

import { run } from '../src/run.mjs'
import { approving } from './fake-gh.mjs'

const REPO = 'octo/app'
const BASE = `repos/${REPO}`
const BASELINE_ID = 7

const baseRoutes = () => ({
  [`GET ${BASE}`]: { default_branch: 'main', visibility: 'public', permissions: { admin: true } },
  ['GET user']: { login: 'octocat' },
  [`GET ${BASE}/git/ref/heads/main`]: { object: { sha: 'head-sha' } },
  [`GET ${BASE}/git/commits/head-sha`]: { tree: { sha: 'tree-sha' } },
  [`GET ${BASE}/rulesets`]: [],
  [`GET ${BASE}/automated-security-fixes`]: { enabled: false, paused: false },
  [`POST ${BASE}/git/trees`]: { sha: 'new-tree' },
  [`POST ${BASE}/git/commits`]: { sha: 'new-commit' },
  [`POST ${BASE}/pulls`]: { html_url: 'https://github.com/octo/app/pull/1' },
})

const fakeGh = (routes) => {
  const calls = []
  const gh = (method, path, body) => {
    calls.push({ method, path, body })
    const key = `${method} ${path}`
    if (key in routes) return { ok: true, status: 200, data: routes[key] }
    if (method === 'GET') return { ok: false, status: 404, data: null }
    return { ok: true, status: 200, data: {} }
  }
  return { gh, calls }
}

const runWith = (routes, argv = [REPO]) => {
  const { gh, calls } = fakeGh(routes)
  const lines = []
  run(argv, { gh, ...approving, log: (line) => lines.push(line) })
  return { lines, writes: calls.filter((call) => call.method !== 'GET') }
}

const listed = (overrides) => ({ id: BASELINE_ID, name: 'baseline', target: 'branch', source_type: 'Repository', source: REPO, enforcement: 'active', ...overrides })

const withListed = (entry, extra = {}) => ({ ...baseRoutes(), [`GET ${BASE}/rulesets`]: [entry], ...extra })

const rulesetWrite = (writes) => writes.find((call) => call.path.startsWith(`${BASE}/rulesets`))

const ORG_BASELINE = listed({ id: 3, source_type: 'Organization', source: 'octo' })
const TAG_BASELINE = listed({ id: 4, target: 'tag' })

test('a real run creates a repo ruleset when an organization ruleset is named baseline', () => {
  const { method, path } = rulesetWrite(runWith(withListed(ORG_BASELINE)).writes)
  assert.deepEqual([method, path], ['POST', `${BASE}/rulesets`])
})

test('a real run creates a branch ruleset when a tag ruleset of the repo is named baseline', () => {
  const { method, path } = rulesetWrite(runWith(withListed(TAG_BASELINE)).writes)
  assert.deepEqual([method, path], ['POST', `${BASE}/rulesets`])
})

test('a dry run names the organization ruleset with the baseline name that it leaves alone', () => {
  const { lines } = runWith(withListed(ORG_BASELINE), [REPO, '--dry-run'])
  assert.ok(lines.some((line) => /ruleset 3 .*Organization octo.*branch/.test(line)), lines.join('\n'))
})

test('a dry run names the tag ruleset with the baseline name that it leaves alone', () => {
  const { lines } = runWith(withListed(TAG_BASELINE), [REPO, '--dry-run'])
  assert.ok(lines.some((line) => /ruleset 4 .*Repository octo\/app.*tag/.test(line)), lines.join('\n'))
})

test('reads the target from the ruleset detail when the list entry has no target', () => {
  const entry = listed({ target: undefined })
  const tagDetail = { [`GET ${BASE}/rulesets/${BASELINE_ID}`]: { target: 'tag', enforcement: 'active', rules: [] } }
  const branchDetail = { [`GET ${BASE}/rulesets/${BASELINE_ID}`]: { target: 'branch', enforcement: 'active', rules: [] } }
  assert.equal(rulesetWrite(runWith(withListed(entry, tagDetail)).writes).method, 'POST')
  assert.equal(rulesetWrite(runWith(withListed(entry, branchDetail)).writes).method, 'PUT')
})

const installedDetail = () => ({
  target: 'branch',
  enforcement: 'active',
  conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
  rules: [
    { type: 'pull_request', parameters: { required_approving_review_count: 0, required_review_thread_resolution: false } },
    { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: true, do_not_enforce_on_create: true, required_status_checks: [{ context: 'Tests' }] } },
  ],
})

const rerunRoutes = () => withListed(listed(), { [`GET ${BASE}/rulesets/${BASELINE_ID}`]: installedDetail() })

const sentParameters = (writes, type) => rulesetWrite(writes).body.rules.find((rule) => rule.type === type).parameters

test('a rerun keeps the review thread resolution that the owner turned off', () => {
  const { writes } = runWith(rerunRoutes())
  assert.equal(sentParameters(writes, 'pull_request').required_review_thread_resolution, false)
})

test('a rerun keeps the status checks setting that skips enforcement on create', () => {
  const { writes } = runWith(rerunRoutes())
  assert.equal(sentParameters(writes, 'required_status_checks').do_not_enforce_on_create, true)
})

test('a rerun with the reset flag sends review thread resolution on', () => {
  const { writes } = runWith(rerunRoutes(), [REPO, '--reset', '--check', 'Tests'])
  assert.equal(sentParameters(writes, 'pull_request').required_review_thread_resolution, true)
})

test('a rerun with the reset flag enforces the status checks on create', () => {
  const { writes } = runWith(rerunRoutes(), [REPO, '--reset', '--check', 'Tests'])
  assert.equal(sentParameters(writes, 'required_status_checks').do_not_enforce_on_create, false)
})

test('a first run enforces the status checks on create', () => {
  const { writes } = runWith(baseRoutes(), [REPO, '--check', 'Tests'])
  assert.equal(sentParameters(writes, 'required_status_checks').do_not_enforce_on_create, false)
})

test('a dry run with the reset flag names the review thread resolution that it turns on', () => {
  const { lines } = runWith(rerunRoutes(), [REPO, '--reset', '--check', 'Tests', '--dry-run'])
  assert.ok(lines.some((line) => line.includes('pull_request.required_review_thread_resolution (false -> true)')), lines.join('\n'))
})

test('a dry run with the reset flag names the enforcement on create that it turns on', () => {
  const { lines } = runWith(rerunRoutes(), [REPO, '--reset', '--check', 'Tests', '--dry-run'])
  assert.ok(lines.some((line) => line.includes('required_status_checks.do_not_enforce_on_create (true -> false)')), lines.join('\n'))
})

test('a bare rerun shows no change for the kept thread resolution and enforcement on create', () => {
  const { lines } = runWith(rerunRoutes(), [REPO, '--dry-run'])
  assert.equal(lines.some((line) => /(required_review_thread_resolution|do_not_enforce_on_create) \(/.test(line)), false, lines.join('\n'))
})
