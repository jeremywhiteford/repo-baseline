import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { checkTargetName, duplicateArtifacts, redact, requestEntry, requireToken, summaryLine, unexpectedWrites, verifyTarget } from './integration/guard.mjs'
import { installShim } from './integration/gh-shim.mjs'

const OWNER = 'octo'
const TARGET = `${OWNER}/repo-baseline-test-fresh-123-1`
const TOKEN = `ghp_${'x'.repeat(36)}`

const dirs = []
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const freshDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'repo-baseline-guard-'))
  dirs.push(dir)
  return dir
}

const targetInfo = (overrides = {}) => ({ full_name: TARGET, name: 'repo-baseline-test-fresh-123-1', owner: { login: OWNER }, permissions: { admin: true }, ...overrides })

const fakeGh = (info) => {
  const calls = []
  const gh = (method, path, body) => {
    calls.push({ method, path, body })
    if (method === 'GET' && path === `repos/${TARGET}` && info) return { ok: true, status: 200, data: info }
    return { ok: false, status: 404, data: null, message: 'Not Found' }
  }
  return { gh, calls }
}

test('accepts a target whose name starts with repo-baseline-test- under the allowed owner', () => {
  assert.doesNotThrow(() => checkTargetName(TARGET, OWNER))
})

test('refuses each target whose name does not match repo-baseline-test-*', () => {
  for (const repo of ['octo/repo-baseline', 'octo/app', 'octo/repo-baseline-test-', 'octo/my-repo-baseline-test-a', 'octo/repo-baseline-test-a/b', 'repo-baseline-test-a']) {
    assert.throws(() => checkTargetName(repo, OWNER), /Refused target/, repo)
  }
})

test('accepts the generated name of each scenario and each run ID form', () => {
  for (const repo of ['octo/repo-baseline-test-partial-failure-48658014310-2', 'octo/repo-baseline-test-rerun-local-1a2b3c4d']) {
    assert.doesNotThrow(() => checkTargetName(repo, OWNER), repo)
  }
})

test('refuses a permanent test repo whose name only starts with repo-baseline-test-', () => {
  for (const repo of ['octo/repo-baseline-test-private', 'octo/repo-baseline-test-fresh', 'octo/repo-baseline-test-other-123-1', 'octo/repo-baseline-test-fresh-local-xyz', 'octo/repo-baseline-test-fresh-123']) {
    assert.throws(() => checkTargetName(repo, OWNER), /Refused target/, repo)
  }
})

test('refuses a target under an owner that is not the allowed owner', () => {
  assert.throws(() => checkTargetName('other/repo-baseline-test-a', OWNER), /Refused target/)
})

test('verifies the target identity through the API with reads only', () => {
  const { gh, calls } = fakeGh(targetInfo())
  assert.equal(verifyTarget(gh, TARGET, OWNER).full_name, TARGET)
  assert.deepEqual(calls.map((call) => call.method), ['GET'])
})

test('sends no request when the target name does not match', () => {
  const { gh, calls } = fakeGh(targetInfo())
  assert.throws(() => verifyTarget(gh, 'octo/app', OWNER), /Refused target/)
  assert.deepEqual(calls, [])
})

test('refuses a target that does not exist', () => {
  const { gh } = fakeGh(null)
  assert.throws(() => verifyTarget(gh, TARGET, OWNER), /Refused target .*does not exist/)
})

test('refuses a target that GitHub resolves to a different repo', () => {
  const { gh } = fakeGh(targetInfo({ full_name: `${OWNER}/app`, name: 'app' }))
  assert.throws(() => verifyTarget(gh, TARGET, OWNER), /Refused target .*resolves to octo\/app/)
})

test('refuses a target that a different owner holds', () => {
  const { gh } = fakeGh(targetInfo({ owner: { login: 'other' } }))
  assert.throws(() => verifyTarget(gh, TARGET, OWNER), /Refused target .*owner other/)
})

test('refuses a target where the token has no admin access', () => {
  const { gh } = fakeGh(targetInfo({ permissions: { admin: false } }))
  assert.throws(() => verifyTarget(gh, TARGET, OWNER), /Refused target .*no admin access/)
})

test('stops with a clear message when the integration token is not set', () => {
  assert.throws(() => requireToken({}), /REPO_BASELINE_INTEGRATION_TOKEN is not set/)
})

test('returns the integration token when it is set', () => {
  assert.equal(requireToken({ REPO_BASELINE_INTEGRATION_TOKEN: TOKEN }), TOKEN)
})

test('removes the token and each token-shaped string from a text', () => {
  const text = `failed with ${TOKEN} and github_pat_${'y'.repeat(30)} and secret-value`
  assert.equal(redact(text, ['secret-value']), 'failed with [redacted] and [redacted] and [redacted]')
})

test('records only the method and path of a gh api call', () => {
  const args = ['api', '--method', 'POST', `repos/${TARGET}/rulesets`, '--input', '-']
  assert.deepEqual(requestEntry(args), { method: 'POST', path: `repos/${TARGET}/rulesets` })
})

test('removes a token from the recorded path', () => {
  assert.deepEqual(requestEntry(['api', '--method', 'GET', `repos/${TARGET}?access_token=${TOKEN}`]), { method: 'GET', path: `repos/${TARGET}?access_token=[redacted]` })
})

test('names each write outside the target and each delete as unexpected', () => {
  const requests = [
    { method: 'GET', path: 'repos/octo/other' },
    { method: 'PATCH', path: `repos/${TARGET}` },
    { method: 'POST', path: `repos/${TARGET}/rulesets` },
    { method: 'PATCH', path: 'repos/octo/other' },
    { method: 'PATCH', path: `repos/${TARGET}-2` },
    { method: 'DELETE', path: `repos/${TARGET}/git/refs/heads/repo-baseline` },
  ]
  assert.deepEqual(unexpectedWrites(requests, TARGET), [
    'PATCH repos/octo/other',
    `PATCH repos/${TARGET}-2`,
    `DELETE repos/${TARGET}/git/refs/heads/repo-baseline`,
  ])
})

test('names a second baseline ruleset and a second baseline PR as duplicates', () => {
  const rulesets = [{ name: 'baseline' }, { name: 'baseline' }, { name: 'other' }]
  const pulls = [{ title: 'ci: add the repo baseline' }, { title: 'ci: add the repo baseline' }]
  assert.deepEqual(duplicateArtifacts({ rulesets, pulls }), ['2 rulesets named baseline', '2 baseline PRs'])
})

test('finds no duplicates when the target has one of each', () => {
  assert.deepEqual(duplicateArtifacts({ rulesets: [{ name: 'baseline' }], pulls: [{ title: 'ci: add the repo baseline' }] }), [])
})

test('gives the revision, scenario, outcome and reason in the summary without the token', () => {
  const line = summaryLine({ revision: 'abc123', scenario: 'fresh', outcome: 'failed', reason: `HTTP 401 with ${TOKEN}` }, [TOKEN])
  assert.deepEqual(JSON.parse(line), { revision: 'abc123', scenario: 'fresh', outcome: 'failed', reason: 'HTTP 401 with [redacted]' })
})

test('gives no reason in the summary of a scenario that passed', () => {
  assert.deepEqual(JSON.parse(summaryLine({ revision: 'abc123', scenario: 'fresh', outcome: 'passed' }, [])), { revision: 'abc123', scenario: 'fresh', outcome: 'passed' })
})

const fakeRealGh = () => {
  const dir = freshDir()
  const path = join(dir, 'real-gh')
  const script = [`#!${process.execPath}`, `const input = require('node:fs').readFileSync(0, 'utf8')`, `require('node:fs').writeFileSync(${JSON.stringify(join(dir, 'called'))}, input)`, `require('node:fs').writeFileSync(${JSON.stringify(join(dir, 'path'))}, process.env.PATH)`, `process.stdout.write('{}')`].join('\n')
  writeFileSync(path, script)
  chmodSync(path, 0o755)
  return { dir, path }
}

const runShim = ({ args, input, inject }) => {
  const real = fakeRealGh()
  const shimDir = freshDir()
  const log = join(shimDir, 'requests.jsonl')
  installShim(shimDir)
  const env = { ...process.env, PATH: `${shimDir}:${process.env.PATH}`, REAL_PATH: process.env.PATH, REAL_GH: real.path, REQUEST_LOG: log, INJECT_FAILURE: inject ?? '', TARGET_REPO: TARGET }
  const result = spawnSync(join(shimDir, 'gh'), args, { input, encoding: 'utf8', env })
  return { result, log: readFileSync(log, 'utf8'), calledFile: join(real.dir, 'called'), pathFile: join(real.dir, 'path') }
}

test('the gh shim logs the method and path but not the request body', () => {
  const args = ['api', '--method', 'POST', `repos/${TARGET}/rulesets`, '--input', '-']
  const { result, log, calledFile } = runShim({ args, input: JSON.stringify({ token: TOKEN }) })
  assert.equal(result.status, 0)
  assert.deepEqual(JSON.parse(log), { method: 'POST', path: `repos/${TARGET}/rulesets` })
  assert.equal(log.includes(TOKEN), false)
  assert.equal(readFileSync(calledFile, 'utf8'), JSON.stringify({ token: TOKEN }))
})

test('the gh shim calls the real gh without the shim on the PATH, so that a gh wrapper does not call the shim again', () => {
  const { result, pathFile } = runShim({ args: ['api', '--method', 'GET', `repos/${TARGET}`], input: '' })
  assert.equal(result.status, 0)
  assert.equal(readFileSync(pathFile, 'utf8'), process.env.PATH)
})

test('the gh shim fails the injected request without calling GitHub', () => {
  const args = ['api', '--method', 'POST', `repos/${TARGET}/rulesets`, '--input', '-']
  const { result, calledFile } = runShim({ args, input: '{}', inject: `POST repos/${TARGET}/rulesets` })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /HTTP 500/)
  assert.equal(existsSync(calledFile), false)
})

test('the gh shim prints the HTTP 500 status line on stdout for the injected request, as gh does with --include', () => {
  const args = ['api', '--method', 'POST', `repos/${TARGET}/rulesets`, '--input', '-', '--include']
  const { result } = runShim({ args, input: '{}', inject: `POST repos/${TARGET}/rulesets` })
  assert.match(result.stdout, /^HTTP\/2\.0 500 Internal Server Error\r\n/)
})

test('the gh shim refuses a write to a repo other than the scenario repo without calling GitHub', () => {
  const args = ['api', '--method', 'PATCH', `repos/${OWNER}/other`, '--input', '-']
  const { result, calledFile } = runShim({ args, input: '{}' })
  assert.deepEqual({ status: result.status, called: existsSync(calledFile) }, { status: 1, called: false })
})

test('the gh shim refuses to delete the scenario repo without calling GitHub', () => {
  const { result, calledFile } = runShim({ args: ['api', '--method', 'DELETE', `repos/${TARGET}`], input: '' })
  assert.deepEqual({ status: result.status, called: existsSync(calledFile) }, { status: 1, called: false })
})

test('the gh shim names the refused write', () => {
  const { result } = runShim({ args: ['api', '--method', 'POST', 'user/repos', '--input', '-'], input: '{}' })
  assert.match(result.stderr, /Refused the write POST user\/repos/)
})
