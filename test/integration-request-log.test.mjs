import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { readRequestLog } from './integration/request-log.mjs'

const REPO = 'octo/repo-baseline-test-fresh-123-1'
const TOKEN = `ghp_${'x'.repeat(36)}`
const INVOCATION = `CLI run 2 (${REPO} --dry-run)`
const READ = { method: 'GET', path: `repos/${REPO}` }
const WRITE = { method: 'PATCH', path: `repos/${REPO}` }

const dirs = []
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const logPath = (content) => {
  const dir = mkdtempSync(join(tmpdir(), 'repo-baseline-request-log-'))
  dirs.push(dir)
  const log = join(dir, 'requests.jsonl')
  if (content !== undefined) writeFileSync(log, content)
  return log
}

const lines = (...entries) => entries.map((entry) => `${JSON.stringify(entry)}\n`).join('')

const read = (log, overrides = {}) => readRequestLog({ log, invocation: INVOCATION, repo: REPO, status: 0, stderr: '', ...overrides })

test('returns each request of a valid read-only log', () => {
  const requests = [READ, { method: 'GET', path: `repos/${REPO}/rulesets` }]
  assert.deepEqual(read(logPath(lines(...requests))), requests)
})

test('returns each request of a valid log that contains a write', () => {
  assert.deepEqual(read(logPath(lines(READ, WRITE))), [READ, WRITE])
})

test('fails and names the invocation when a successful run has no request log', () => {
  const log = logPath()
  assert.throws(() => read(log), (error) => error.message.includes(INVOCATION) && error.message.includes('missing') && error.message.includes(log))
})

test('fails when a successful run has an empty request log', () => {
  assert.throws(() => read(logPath('')), (error) => error.message.includes(INVOCATION) && error.message.includes('empty'))
})

test('fails when the request log cannot be read', () => {
  const log = logPath(lines(READ))
  chmodSync(log, 0o000)
  assert.throws(() => read(log), (error) => error.message.includes(INVOCATION) && error.message.includes('Cannot read'))
})

test('fails and names the line when the last record of the log is truncated', () => {
  const log = logPath(`${lines(READ)}{"method":"PATCH","pa`)
  assert.throws(() => read(log), (error) => error.message.includes(INVOCATION) && error.message.includes(`line 2 of ${log}`) && error.message.includes('truncated'))
})

test('fails and names the line when a valid write is followed by malformed JSON', () => {
  const log = logPath(`${lines(READ, WRITE)}not json\n`)
  assert.throws(() => read(log), (error) => error.message.includes(INVOCATION) && error.message.includes(`line 3 of ${log}`) && error.message.includes('not valid JSON'))
})

test('fails when a line is valid JSON but not a request record', () => {
  for (const record of [null, [], 'GET', { method: 'GET' }, { method: 'FETCH', path: `repos/${REPO}` }, { method: 'GET', path: '' }]) {
    assert.throws(() => read(logPath(lines(READ, record))), (error) => error.message.includes('line 2') && error.message.includes('not a request record'), JSON.stringify(record))
  }
})

test('does not put the content of a malformed line in the error', () => {
  assert.throws(() => read(logPath(`${lines(READ)}${TOKEN}\n`)), (error) => !error.message.includes(TOKEN))
})

test('fails a zero-write log that has no read of the target repo', () => {
  const log = logPath(lines({ method: 'GET', path: 'user' }))
  assert.throws(() => read(log), (error) => error.message.includes(INVOCATION) && error.message.includes(`GET repos/${REPO}`))
})

test('keeps the original CLI error when the CLI fails before it writes a log', () => {
  const stderr = `Unknown option: --nope\nUsage: repo-baseline <owner/repo>\n`
  assert.throws(() => read(logPath(), { status: 1, stderr }), (error) => error.message.includes(INVOCATION) && error.message.includes('exited with status 1') && error.message.includes(stderr.trim()))
})

test('removes a token from the original CLI error', () => {
  assert.throws(() => read(logPath(), { status: 1, stderr: `bad token ${TOKEN}` }), (error) => !error.message.includes(TOKEN) && error.message.includes('[redacted]'))
})
