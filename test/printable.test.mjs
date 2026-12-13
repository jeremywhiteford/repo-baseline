import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { printableLine, printableText } from '../src/printable.mjs'

const BIN = fileURLToPath(new URL('../bin/repo-baseline.mjs', import.meta.url))
const ROUTES_GH = fileURLToPath(new URL('./routes-gh.mjs', import.meta.url))
const REPO = 'octo/app'
const BASE = `repos/${REPO}`
const ESC = '\u001b'
const ERASE_LINE = `${ESC}[1A${ESC}[2K`
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/

const encode = (text) => Buffer.from(text).toString('base64')

const routes = (workflow) => ({
  [`GET ${BASE}`]: { default_branch: 'main', visibility: 'public', permissions: { admin: true } },
  'GET user': { login: 'octocat' },
  [`GET ${BASE}/git/ref/heads/main`]: { object: { sha: 'head-sha' } },
  [`GET ${BASE}/git/commits/head-sha`]: { tree: { sha: 'tree-sha' } },
  [`GET ${BASE}/rulesets`]: [],
  [`GET ${BASE}/automated-security-fixes`]: { enabled: false, paused: false },
  [`GET ${BASE}/contents/.github/workflows?ref=main`]: [{ name: 'ci.yml', path: '.github/workflows/ci.yml' }],
  [`GET ${BASE}/contents/.github/workflows/ci.yml?ref=main`]: { content: encode(workflow) },
})

const runBin = (argv, routeMap) => {
  const dir = mkdtempSync(join(tmpdir(), 'printable-gh-'))
  const routesFile = join(dir, 'routes.json')
  writeFileSync(routesFile, JSON.stringify(routeMap))
  writeFileSync(join(dir, 'gh'), `#!/bin/sh\nexec '${process.execPath}' '${ROUTES_GH}' "$@"\n`)
  chmodSync(join(dir, 'gh'), 0o755)
  return spawnSync(process.execPath, [BIN, ...argv], { encoding: 'utf8', env: { ...process.env, ROUTES_FILE: routesFile, PATH: `${dir}:${process.env.PATH}` } })
}

test('a printable line shows an escape character as a visible code', () => {
  assert.equal(printableLine(`a${ESC}[2Kb`), 'a\\x1b[2Kb')
})

test('a printable line shows a newline and a carriage return as visible codes', () => {
  assert.equal(printableLine('a\nb\rc'), 'a\\x0ab\\x0dc')
})

test('a printable line keeps a tab', () => {
  assert.equal(printableLine('a\tb'), 'a\tb')
})

test('a printable line shows DEL and the C1 controls as visible codes', () => {
  assert.equal(printableLine('a\u007fb\u0080c\u009bd'), 'a\\x7fb\\x80c\\x9bd')
})

test('a printable line keeps other Unicode text', () => {
  assert.equal(printableLine('café ✓ 漢字  '), 'café ✓ 漢字  ')
})

test('a printable text keeps a newline and a tab', () => {
  assert.equal(printableText('a\n\tb'), 'a\n\tb')
})

test('a printable text shows an escape character and a carriage return as visible codes', () => {
  assert.equal(printableText(`a${ESC}b\rc`), 'a\\x1bb\\x0dc')
})

test('a dry run prints no control character from a workflow uses value', () => {
  const result = runBin([REPO, '--dry-run'], routes(`on: push\njobs:\n  build:\n    steps:\n      - uses: third/party${ERASE_LINE}@v1\n`))
  assert.equal(CONTROL.test(result.stdout), false, JSON.stringify(result.stdout))
})

test('a dry run shows the control characters of a workflow uses value as visible codes', () => {
  const result = runBin([REPO, '--dry-run'], routes(`on: push\njobs:\n  build:\n    steps:\n      - uses: third/party${ERASE_LINE}@v1\n`))
  assert.ok(result.stdout.includes('third/party\\x1b[1A\\x1b[2K@v1'), result.stdout)
})

test('an error prints no control character from a GitHub error message', () => {
  const result = runBin([REPO, '--dry-run'], { [`ERROR GET ${BASE}`]: { message: `Not Found${ERASE_LINE}` } })
  assert.equal(CONTROL.test(result.stderr), false, JSON.stringify(result.stderr))
})
