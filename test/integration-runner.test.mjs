import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { parseArgs } from './integration/run.mjs'
import { SCENARIOS } from './integration/scenarios.mjs'
import { SCENARIO_NAMES } from './integration/guard.mjs'

const RUNNER = new URL('./integration/run.mjs', import.meta.url).pathname

const dirs = []
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const fakeGhDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'repo-baseline-runner-'))
  dirs.push(dir)
  writeFileSync(join(dir, 'gh'), `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(join(dir, 'called'))}, '1')\n`)
  chmodSync(join(dir, 'gh'), 0o755)
  return dir
}

test('the runner stops before any gh call when the integration token is not set', () => {
  const dir = fakeGhDir()
  const env = { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY_OWNER: 'octo' }
  const result = spawnSync(process.execPath, [RUNNER, '--scenario', 'fresh'], { encoding: 'utf8', env })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /REPO_BASELINE_INTEGRATION_TOKEN is not set/)
  assert.equal(existsSync(join(dir, 'called')), false)
})

test('runs every scenario for the all value', () => {
  assert.deepEqual(parseArgs(['--owner', 'octo', '--scenario', 'all'], {}).scenarios, Object.keys(SCENARIOS))
})

test('covers a fresh repo, a protected repo, a monorepo, a rerun and a partial failure', () => {
  assert.deepEqual(Object.keys(SCENARIOS), ['fresh', 'protected', 'monorepo', 'rerun', 'partial-failure'])
})

test('refuses an unknown scenario', () => {
  assert.throws(() => parseArgs(['--owner', 'octo', '--scenario', 'nope'], {}), /Unknown scenario: nope/)
})

test('takes the owner from the workflow when no owner is given', () => {
  assert.equal(parseArgs(['--scenario', 'fresh'], { GITHUB_REPOSITORY_OWNER: 'octo' }).owner, 'octo')
})

test('needs an owner and a scenario', () => {
  assert.throws(() => parseArgs(['--scenario', 'fresh'], {}), /--owner/)
  assert.throws(() => parseArgs(['--owner', 'octo'], {}), /--scenario/)
})

test('the target guard knows each scenario name', () => {
  assert.deepEqual(SCENARIO_NAMES, Object.keys(SCENARIOS))
})

test('requires valid request records and a captured read', async () => {
  const { readRequests } = await import('./integration/run.mjs')
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'baseline-log-test-'))
  const log = join(dir, 'requests.jsonl')
  try {
    assert.throws(() => readRequests(log), /ENOENT/)
    for (const value of ['', '{"method":"PUT","path":"repos/o/r"}\n{', 'null', '{"method":"PUT","path":"repos/o/r"}']) {
      writeFileSync(log, value)
      assert.throws(() => readRequests(log), /request log line|request record|no GitHub reads/)
    }
    const read = { method: 'GET', path: 'repos/o/r' }
    const write = { method: 'PUT', path: 'repos/o/r' }
    for (const records of [[read], [read, write]]) {
      writeFileSync(log, records.map((record) => JSON.stringify(record)).join('\n'))
      assert.deepEqual(readRequests(log), records)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
