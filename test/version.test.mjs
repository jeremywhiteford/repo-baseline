import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { currentDocPaths, readDocs } from './pinned-cli.mjs'

const ROOT = new URL('../', import.meta.url)
const BIN = fileURLToPath(new URL('bin/repo-baseline.mjs', ROOT))
const INSTALL = /npx github:jeremywhiteford\/repo-baseline(\S*)/g
const ATTESTED_SHA_REF = '#$SHA'

const readText = (path) => readFileSync(new URL(path, ROOT), 'utf8')
const packageVersion = () => JSON.parse(readText('package.json')).version
const currentDocs = () => readDocs(fileURLToPath(ROOT), currentDocPaths(fileURLToPath(ROOT)))
const runBin = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' })

test('prints the package version for the version flag', () => {
  assert.equal(runBin('--version').stdout, `${packageVersion()}\n`)
})

test('exits with success for the version flag', () => {
  assert.equal(runBin('--version').status, 0)
})

test('pins each install command in the docs outside the real run to the tag of the package version', () => {
  const refs = [...currentDocs().matchAll(INSTALL)].map((match) => match[1]).filter((ref) => ref !== ATTESTED_SHA_REF)
  assert.ok(refs.length > 0)
  assert.deepEqual(refs, refs.map(() => `#v${packageVersion()}`))
})

test('names this repo as the source in the package metadata', () => {
  assert.deepEqual(JSON.parse(readText('package.json')).repository, { type: 'git', url: 'git+https://github.com/jeremywhiteford/repo-baseline.git' })
})
