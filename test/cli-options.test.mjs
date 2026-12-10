import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { candidatePackage, documentedInvocations, freshDir, ghCalls, isRead, publishedTag, rejectedInvocations } from './pinned-cli.mjs'

const readText = (root, path) => readFileSync(join(root, path), 'utf8')
const packageVersion = (root) => JSON.parse(readText(root, 'package.json')).version

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const README = readText(ROOT, 'README.md')
const CURRENT_TAG = `v${packageVersion(ROOT)}`
const COMPARE = '--compare'

const invocationsFor = (ref) => documentedInvocations(README).filter((invocation) => invocation.ref === ref)
const lines = (invocations) => invocations.map((invocation) => invocation.line)

test('the candidate package accepts each command and option that the README documents for the package version', () => {
  const invocations = invocationsFor(CURRENT_TAG)
  assert.ok(invocations.length > 0)
  assert.deepEqual(lines(rejectedInvocations(candidatePackage(ROOT), invocations)), [])
})

test('each published tag that the README pins accepts the commands and options that the README documents for it', (t) => {
  const refs = [...new Set(documentedInvocations(README).map((invocation) => invocation.ref))]
  const missing = refs.filter((ref) => !publishedTag(ROOT, ref))
  if (missing.length) t.diagnostic(`No local tag for ${missing.join(', ')}. Run git fetch --tags to check them.`)
  const rejected = refs.filter((ref) => !missing.includes(ref)).flatMap((ref) => lines(rejectedInvocations(publishedTag(ROOT, ref), invocationsFor(ref))))
  assert.deepEqual(rejected, [])
})

test('each documented command reaches the fake GitHub and sends no write', () => {
  const runs = ghCalls(candidatePackage(ROOT), invocationsFor(CURRENT_TAG))
  const silent = runs.filter(({ calls }) => calls.length === 0).map(({ line }) => line)
  const writes = runs.flatMap(({ calls }) => calls.filter((call) => !isRead(call)).map((call) => call.join(' ')))
  assert.deepEqual({ silent, writes }, { silent: [], writes: [] })
})

const cliWithoutCompare = (version) => {
  const root = freshDir()
  mkdirSync(join(root, 'bin'))
  writeFileSync(join(root, 'package.json'), JSON.stringify({ version }))
  writeFileSync(
    join(root, 'bin', 'repo-baseline.mjs'),
    [
      `const argv = process.argv.slice(2)`,
      `if (argv.includes('--version')) console.log(${JSON.stringify(version)})`,
      `else if (argv.includes('${COMPARE}')) { console.error('Unknown option: ${COMPARE}\\nUsage: repo-baseline <owner/repo>'); process.exitCode = 1 }`,
    ].join('\n'),
  )
  return root
}

test('rejects a pinned CLI that reports the package version but lacks a documented option', () => {
  const root = cliWithoutCompare(packageVersion(ROOT))
  const rejected = lines(rejectedInvocations(root, invocationsFor(CURRENT_TAG)))
  assert.ok(rejected.length > 0 && rejected.every((line) => line.includes(COMPARE)), rejected.join('\n'))
})
