import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'

import { expectChecksPass, expectMergeBlocked, squashMerge, waitForChecks } from './integration/ci.mjs'
import { MONOREPO_CHECKS, RELEASE_CHECK, monorepoFiles, monorepoFlow } from './integration/scenarios.mjs'
import { TEMPLATE_PATHS } from '../src/template.mjs'

const REPO = 'octo/repo-baseline-test-monorepo-local-1a2b3c4d'
const SHA = 'a'.repeat(40)
const RUN_URL = 'https://github.com/octo/run/1'
const PINNED_ACTION = /uses: [\w.-]+\/[\w.-]+@[0-9a-f]{40}\b/

const dirs = []
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const checkRun = (name, overrides = {}) => ({ id: 1, name, head_sha: SHA, status: 'completed', conclusion: 'success', html_url: RUN_URL, ...overrides })

const fakeClock = () => {
  let time = 0
  return { now: () => time, sleep: (ms) => (time += ms) }
}

const pollingApi = (responses) => {
  const calls = []
  const api = (method, path) => {
    calls.push(`${method} ${path}`)
    return { total_count: 0, check_runs: responses[Math.min(calls.length, responses.length) - 1] }
  }
  return { api, calls }
}

const waitArgs = (api, overrides = {}) => ({ api, repo: REPO, sha: SHA, names: ['API tests', 'Web tests'], timeoutMs: 60000, intervalMs: 10000, ...fakeClock(), ...overrides })

test('waits until each expected job completes on the given commit', () => {
  const { api, calls } = pollingApi([[checkRun('API tests', { status: 'in_progress', conclusion: null })], [checkRun('API tests'), checkRun('Web tests')]])
  const runs = waitForChecks(waitArgs(api))
  assert.deepEqual(runs.map((run) => run.name), ['API tests', 'Web tests'])
  assert.deepEqual(calls, [`GET repos/${REPO}/commits/${SHA}/check-runs?per_page=100`, `GET repos/${REPO}/commits/${SHA}/check-runs?per_page=100`])
})

test('ignores a check run of a different commit', () => {
  const { api } = pollingApi([[checkRun('API tests'), checkRun('Web tests', { head_sha: 'b'.repeat(40) })], [checkRun('API tests'), checkRun('Web tests')]])
  const runs = waitForChecks(waitArgs(api))
  assert.equal(runs.find((run) => run.name === 'Web tests').head_sha, SHA)
})

test('uses the newest run when a job ran more than one time', () => {
  const { api } = pollingApi([[checkRun('API tests', { id: 1, conclusion: 'failure' }), checkRun('API tests', { id: 2 }), checkRun('Web tests')]])
  assert.equal(waitForChecks(waitArgs(api)).find((run) => run.name === 'API tests').conclusion, 'success')
})

test('stops at the timeout and names each job, the commit, the state and the run URL', () => {
  const { api } = pollingApi([[checkRun('API tests', { status: 'in_progress', conclusion: null })]])
  assert.throws(() => waitForChecks(waitArgs(api)), (error) => {
    assert.match(error.message, /did not complete in 60 seconds/)
    assert.match(error.message, new RegExp(SHA))
    assert.match(error.message, /API tests: in_progress https:\/\/github.com\/octo\/run\/1/)
    assert.match(error.message, /Web tests: not started/)
    return true
  })
})

test('passes when each job succeeds', () => {
  assert.doesNotThrow(() => expectChecksPass([checkRun('API tests'), checkRun('Web tests')], SHA))
})

test('names the failed job, the commit, the state and the run URL when a job fails', () => {
  assert.throws(() => expectChecksPass([checkRun('API tests'), checkRun('Web tests', { conclusion: 'failure' })], SHA), (error) => {
    assert.match(error.message, new RegExp(`checks on ${SHA} did not pass`))
    assert.match(error.message, /Web tests: completed\/failure https:\/\/github.com\/octo\/run\/1/)
    return true
  })
})

const BLOCKED_REASON = 'Repository rule violations found\n\nRequired status check "Web tests" is failing.\n\n'
const BLOCKED = { ok: false, status: 405, message: BLOCKED_REASON }
const OPEN_PULL = { merged: false, state: 'open', head: { sha: SHA } }

const mergeApi = ({ mergeResult, pull = OPEN_PULL, runs = [checkRun('Web tests', { conclusion: 'failure' })] }) => {
  const calls = []
  const gh = (method, path, body) => {
    calls.push({ method, path, body })
    if (method === 'PUT') return mergeResult
    if (path.includes('/check-runs')) return { ok: true, status: 200, data: { check_runs: runs } }
    return { ok: true, status: 200, data: pull }
  }
  const api = (method, path, body) => gh(method, path, body).data
  return { gh, api, calls }
}

const expectBlocked = (fake) => expectMergeBlocked({ ...mergeApi(fake), repo: REPO }, 7, SHA, 'Web tests')

test('squash merges the PR at the checked commit and returns the merge commit', () => {
  const { gh, api, calls } = mergeApi({ mergeResult: { ok: true, status: 200, data: { merged: true, sha: 'c'.repeat(40) } } })
  assert.equal(squashMerge({ gh, api, repo: REPO }, 7, SHA), 'c'.repeat(40))
  assert.deepEqual(calls[0], { method: 'PUT', path: `repos/${REPO}/pulls/7/merge`, body: { merge_method: 'squash', sha: SHA } })
})

test('accepts a merge that the failed required check blocked on the checked commit', () => {
  assert.equal(expectBlocked({ mergeResult: BLOCKED }), 'HTTP 405: Repository rule violations found Required status check "Web tests" is failing.')
})

test('reads the check runs of the checked commit after the refused merge', () => {
  const { gh, api, calls } = mergeApi({ mergeResult: BLOCKED })
  expectMergeBlocked({ gh, api, repo: REPO }, 7, SHA, 'Web tests')
  assert.ok(calls.some(({ method, path }) => method === 'GET' && path === `repos/${REPO}/commits/${SHA}/check-runs?per_page=100`))
})

test('fails when GitHub merges a PR with a failed required check', () => {
  assert.throws(() => expectBlocked({ mergeResult: { ok: true, status: 200, data: { merged: true, sha: 'c'.repeat(40) } }, pull: { ...OPEN_PULL, merged: true, state: 'closed' } }), /merged PR #7 with a failed required check/)
})

test('fails on an HTTP 500 even when the PR stays open', () => {
  assert.throws(() => expectBlocked({ mergeResult: { ok: false, status: 500, message: 'Server Error' } }), /HTTP 500: Server Error/)
})

const UNRELATED_ERRORS = [
  [401, 'Bad credentials'],
  [403, 'API rate limit exceeded for installation'],
  [409, 'Head branch was modified. Review and try the merge again.'],
  [0, 'error connecting to api.github.com'],
]

UNRELATED_ERRORS.forEach(([status, message]) => {
  test(`fails on an unrelated refusal with HTTP ${status} and names the status and the reason`, () => {
    assert.throws(() => expectBlocked({ mergeResult: { ok: false, status, message } }), (error) => {
      assert.ok(error.message.includes(`HTTP ${status}: ${message}`), error.message)
      return true
    })
  })
})

test('fails when the refusal does not name a required status check', () => {
  assert.throws(() => expectBlocked({ mergeResult: { ok: false, status: 405, message: 'Repository rule violations found\n\n' } }), /cannot attribute.*HTTP 405: Repository rule violations found/)
})

test('fails when the refusal names a different required check', () => {
  const message = 'Repository rule violations found\n\nRequired status check "API tests" is failing.'
  assert.throws(() => expectBlocked({ mergeResult: { ok: false, status: 405, message } }), /cannot attribute.*"API tests"/)
})

test('fails when the head of the PR moved away from the checked commit', () => {
  const moved = 'b'.repeat(40)
  assert.throws(() => expectBlocked({ mergeResult: BLOCKED, pull: { ...OPEN_PULL, head: { sha: moved } } }), new RegExp(`head of PR #7 is ${moved}, not ${SHA}`))
})

test('fails when the PR is closed without a merge', () => {
  assert.throws(() => expectBlocked({ mergeResult: BLOCKED, pull: { ...OPEN_PULL, state: 'closed' } }), /PR #7 is closed/)
})

test('fails when the required check passed on the checked commit', () => {
  assert.throws(() => expectBlocked({ mergeResult: BLOCKED, runs: [checkRun('Web tests')] }), /Web tests: completed\/success/)
})

test('fails when the required check has no run on the checked commit', () => {
  assert.throws(() => expectBlocked({ mergeResult: BLOCKED, runs: [checkRun('Web tests', { head_sha: 'b'.repeat(40), conclusion: 'failure' })] }), /Web tests: not started/)
})

test('fails when the required check did not complete on the checked commit', () => {
  assert.throws(() => expectBlocked({ mergeResult: BLOCKED, runs: [checkRun('Web tests', { status: 'in_progress', conclusion: null })] }), /Web tests: in_progress/)
})

test('limits the reason in the error to one line of 300 characters', () => {
  const message = `Server Error\n${'x'.repeat(400)}`
  assert.throws(() => expectBlocked({ mergeResult: { ok: false, status: 500, message } }), (error) => {
    const reason = error.message.split('HTTP 500: ')[1]
    assert.equal(reason.includes('\n'), false)
    assert.ok(reason.length <= 300)
    return true
  })
})

const writeFixture = (files) => {
  const dir = mkdtempSync(join(tmpdir(), 'repo-baseline-fixture-'))
  dirs.push(dir)
  files.forEach(([path, text]) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  })
  return dir
}

const withoutTestContext = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'NODE_TEST_CONTEXT'))

const workspaceTest = (dir, workspace) => spawnSync(process.execPath, ['--test'], { cwd: join(dir, 'packages', workspace), encoding: 'utf8', env: withoutTestContext() }).status

test('the monorepo fixture runs real tests in two workspaces and the web test fails before the fix', () => {
  const dir = writeFixture(monorepoFiles({ broken: true }))
  assert.equal(workspaceTest(dir, 'api'), 0)
  assert.notEqual(workspaceTest(dir, 'web'), 0)
})

test('the web test of the monorepo fixture passes after the fix', () => {
  const dir = writeFixture(monorepoFiles({ broken: false }))
  assert.equal(workspaceTest(dir, 'web'), 0)
})

test('the fixture workflows pin each action to a full commit SHA and name each expected job', () => {
  const files = Object.fromEntries(monorepoFiles({ broken: true }))
  const workflows = [files['.github/workflows/ci.yml'], files['.github/workflows/release.yml']]
  workflows.forEach((text) => text.split('\n').filter((line) => line.includes('uses:')).forEach((line) => assert.match(line, PINNED_ACTION)))
  MONOREPO_CHECKS.forEach((name) => assert.match(files['.github/workflows/ci.yml'], new RegExp(`name: ${name}\\n`)))
  assert.match(files['.github/workflows/release.yml'], new RegExp(`name: ${RELEASE_CHECK}\\n`))
  assert.equal(files['.github/workflows/ci.yml'].includes('echo ok'), false)
})

const BASE_SHA = '1'.repeat(40)
const FAILING_SHA = '2'.repeat(40)
const FIXED_SHA = '3'.repeat(40)
const MERGE_SHA = '4'.repeat(40)

const conclusionFor = (sha, name) => (sha === FAILING_SHA && name === 'Web tests' ? 'failure' : 'success')

const checkRunsFor = (sha) => [...MONOREPO_CHECKS, RELEASE_CHECK].map((name) => checkRun(name, { head_sha: sha, conclusion: conclusionFor(sha, name) }))

const flowRoutes = (state) => [
  [/^GET .*\/pulls\?head=/, () => [{ number: 7, head: { sha: state.head } }]],
  [/^GET .*\/pulls\/7$/, () => ({ number: 7, merged: state.merged, state: state.merged ? 'closed' : 'open', head: { sha: state.head } })],
  [/^GET .*\/contents\/packages\/web\/greeting\.mjs\?ref=repo-baseline$/, () => ({ sha: 'blob' })],
  [/^PUT .*\/contents\/packages\/web\/greeting\.mjs$/, () => ((state.head = FIXED_SHA), { commit: { sha: FIXED_SHA } })],
  [/^GET .*\/check-runs/, (path) => ({ check_runs: checkRunsFor(path.split('/commits/')[1].split('/')[0]) })],
  [/^GET .*\/contents\/.*\?ref=/, () => ({ sha: 'blob' })],
  [/^GET .*\/commits\//, () => ({ commit: { message: 'ci: add the repo baseline (#7)' }, parents: [{ sha: BASE_SHA }] })],
]

const flowContext = (overrides = {}) => {
  const state = { head: FAILING_SHA, merged: false, calls: [], cliRuns: 0, ...overrides }
  const routes = flowRoutes(state)
  const gh = (method, path, body) => {
    state.calls.push(`${method} ${path}`)
    if (method === 'PUT' && path.endsWith('/merge')) {
      if (state.mergeFailure) return state.mergeFailure
      if (state.head === FAILING_SHA) return BLOCKED
      state.merged = true
      return { ok: true, status: 200, data: { merged: true, sha: MERGE_SHA } }
    }
    const route = routes.find(([pattern]) => pattern.test(`${method} ${path}`))
    if (!route) throw new Error(`No fake route for ${method} ${path}`)
    return { ok: true, status: 200, data: route[1](path) }
  }
  const api = (method, path, body) => gh(method, path, body).data
  const cli = (args) => {
    state.calls.push(`cli ${args.join(' ')}`)
    if (args.includes('--dry-run')) return { status: 0, stdout: '', stderr: '', requests: [] }
    state.cliRuns += 1
    const writes = state.cliRuns === 3 ? [] : [{ method: 'PUT', path: `repos/${REPO}/rulesets/1` }]
    return { status: 0, stdout: '', stderr: '', requests: writes }
  }
  return { state, context: { gh, api, cli, repo: REPO, ...fakeClock() } }
}

const indexOfCall = (calls, pattern) => calls.findIndex((call) => pattern.test(call))

test('the monorepo flow sees the failed check block the merge before it fixes the fixture', () => {
  const { state, context } = flowContext()
  monorepoFlow(context)
  const refused = indexOfCall(state.calls, new RegExp(`^PUT .*/merge$`))
  const fixed = indexOfCall(state.calls, /^PUT .*greeting\.mjs$/)
  assert.ok(refused > -1 && fixed > refused)
  assert.ok(indexOfCall(state.calls, new RegExp(`check-runs`)) < refused)
})

test('the monorepo flow stops before the fix when a GitHub outage refuses the merge', () => {
  const { state, context } = flowContext({ mergeFailure: { ok: false, status: 500, message: 'Server Error' } })
  assert.throws(() => monorepoFlow(context), /HTTP 500: Server Error/)
  assert.equal(indexOfCall(state.calls, /^PUT .*greeting\.mjs$/), -1)
})

test('the monorepo flow squash merges at the fixed commit after its checks pass', () => {
  const { state, context } = flowContext()
  monorepoFlow(context)
  assert.ok(state.merged)
  assert.ok(indexOfCall(state.calls, new RegExp(`commits/${FIXED_SHA}/check-runs`)) > -1)
})

test('the monorepo flow checks the merged files and the release job on the merge commit', () => {
  const { state, context } = flowContext()
  monorepoFlow(context)
  TEMPLATE_PATHS.forEach((path) => assert.ok(state.calls.includes(`GET repos/${REPO}/contents/${path}?ref=${MERGE_SHA}`), path))
  assert.ok(state.calls.includes(`GET repos/${REPO}/commits/${MERGE_SHA}/check-runs?per_page=100`))
})

test('the monorepo flow runs setup two more times after the merge', () => {
  const { state, context } = flowContext()
  monorepoFlow(context)
  const merged = state.calls.findLastIndex((call) => /^PUT .*\/merge$/.test(call))
  const cliCalls = state.calls.map((call, index) => [call, index]).filter(([call]) => call.startsWith('cli ') && !call.includes('--dry-run'))
  assert.equal(cliCalls.length, 3)
  assert.ok(cliCalls.slice(1).every(([, index]) => index > merged))
})

test('the monorepo flow fails when the last setup run sends a write', () => {
  const { state, context } = flowContext()
  const cli = context.cli
  const noisy = (args) => ({ ...cli(args), requests: [{ method: 'PATCH', path: `repos/${REPO}` }] })
  assert.throws(() => monorepoFlow({ ...context, cli: noisy }), /The last run sent writes: PATCH repos\//)
  assert.ok(state.merged)
})

test('the monorepo flow waits for a dry run with no change before the last setup run', () => {
  const { state, context } = flowContext()
  monorepoFlow(context)
  const cliCalls = state.calls.filter((call) => call.startsWith('cli '))
  assert.deepEqual(cliCalls.slice(-2), [`cli ${['--check', 'API tests', '--check', 'Web tests', '--dry-run', '--verbose'].join(' ')}`, `cli ${['--check', 'API tests', '--check', 'Web tests'].join(' ')}`])
})
