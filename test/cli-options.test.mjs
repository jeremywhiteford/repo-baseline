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

const invocationsIn = (readme, ref) => documentedInvocations(readme).filter((invocation) => invocation.ref === ref)
const invocationsFor = (ref) => invocationsIn(README, ref)
const lines = (invocations) => invocations.map((invocation) => invocation.line)

const NO_TAG_RAN = 'No published tag ran. Run git fetch --tags, then run the test again.'
const missingTagFailure = (ref) => `No local tag for ${ref}. Run git fetch --tags, then run the test again.`

const publishedTagCheck = (root, readme, candidateTag) => {
  const refs = [...new Set(documentedInvocations(readme).map((invocation) => invocation.ref))]
  const ran = refs.filter((ref) => publishedTag(root, ref))
  const missing = refs.filter((ref) => !ran.includes(ref) && ref !== candidateTag)
  const rejected = ran.flatMap((ref) => lines(rejectedInvocations(publishedTag(root, ref), invocationsIn(readme, ref))))
  const empty = ran.length === 0 ? [NO_TAG_RAN] : []
  return { ran, failures: [...missing.map(missingTagFailure), ...empty, ...rejected] }
}

test('the candidate package accepts each command and option that the README documents for the package version', () => {
  const invocations = invocationsFor(CURRENT_TAG)
  assert.ok(invocations.length > 0)
  assert.deepEqual(lines(rejectedInvocations(candidatePackage(ROOT), invocations)), [])
})

test('each published tag that the README pins accepts the commands and options that the README documents for it', (t) => {
  const { ran, failures } = publishedTagCheck(ROOT, README, CURRENT_TAG)
  t.diagnostic(`Checked tags: ${ran.join(', ') || 'none'}`)
  assert.deepEqual(failures, [])
})

const UNPUBLISHED_TAG = 'v9.9.9'
const MISSING_HISTORICAL_TAG = 'v0.0.9'
const HISTORICAL_TAG = 'v0.2.1'
const installLine = (ref) => `npx github:jeremywhiteford/repo-baseline#${ref} owner/repo --dry-run`
const readmeFor = (refs) => refs.map(installLine).join('\n')

test('fails when a historical tag that the README pins is missing', () => {
  const { failures } = publishedTagCheck(ROOT, readmeFor([MISSING_HISTORICAL_TAG, UNPUBLISHED_TAG]), UNPUBLISHED_TAG)
  assert.ok(failures.some((failure) => failure.includes(MISSING_HISTORICAL_TAG)), failures.join('\n'))
})

test('fails when the README pins no published tag', () => {
  const { ran, failures } = publishedTagCheck(ROOT, readmeFor([UNPUBLISHED_TAG]), UNPUBLISHED_TAG)
  assert.deepEqual({ ran, failed: failures.length > 0 }, { ran: [], failed: true })
})

test('lets an unpublished package version skip the published tag check', () => {
  const { ran, failures } = publishedTagCheck(ROOT, readmeFor([HISTORICAL_TAG, UNPUBLISHED_TAG]), UNPUBLISHED_TAG)
  assert.deepEqual({ ran, failures }, { ran: [HISTORICAL_TAG], failures: [] })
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
