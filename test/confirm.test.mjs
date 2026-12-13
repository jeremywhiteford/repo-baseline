import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const BIN = fileURLToPath(new URL('../bin/repo-baseline.mjs', import.meta.url))
const ROUTES_GH = fileURLToPath(new URL('./routes-gh.mjs', import.meta.url))
const REPO = 'octo/app'
const BASE = `repos/${REPO}`

const routes = () => ({
  [`GET ${BASE}`]: { default_branch: 'main', visibility: 'public', permissions: { admin: true } },
  'GET user': { login: 'octocat' },
  [`GET ${BASE}/git/ref/heads/main`]: { object: { sha: 'head-sha' } },
  [`GET ${BASE}/rulesets`]: [],
  [`GET ${BASE}/automated-security-fixes`]: { enabled: false, paused: false },
})

const runBin = (argv, input) => {
  const dir = mkdtempSync(join(tmpdir(), 'confirm-gh-'))
  const routesFile = join(dir, 'routes.json')
  writeFileSync(routesFile, JSON.stringify(routes()))
  writeFileSync(join(dir, 'gh'), `#!/bin/sh\nexec '${process.execPath}' '${ROUTES_GH}' "$@"\n`)
  chmodSync(join(dir, 'gh'), 0o755)
  return spawnSync(process.execPath, [BIN, ...argv], { input, encoding: 'utf8', env: { ...process.env, ROUTES_FILE: routesFile, PATH: `${dir}:${process.env.PATH}` } })
}

test('the command stops a real run with piped stdin and no --yes before any write', () => {
  const result = runBin([REPO], 'y\n')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /stdin is not a terminal.*made no change.*--yes/s)
})
