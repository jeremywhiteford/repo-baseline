import assert from 'node:assert/strict'
import { test } from 'node:test'

import { run } from '../src/run.mjs'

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
  run(argv, { gh, log: (line) => lines.push(line) })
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
