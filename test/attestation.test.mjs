import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { documentedInvocations, freshDir } from './pinned-cli.mjs'

const readText = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const SECURITY_DOC = readText('docs/security.md')
const RELEASING = readText('RELEASING.md')
const ADR_RELEASES = readText('docs/adr/0005-attested-immutable-releases.md')
const VERIFY_LINK = 'docs/security.md#verify-the-release-before-you-run-it'
const PACKAGE_TAG = `v${JSON.parse(readText('package.json')).version}`
const PINNED_SHA = '#$SHA '
const ATTESTED_SHA = '0123456789abcdef0123456789abcdef01234567'
const SHELL_BLOCK = /^ *```sh\n([\s\S]*?)^ *```/gm
const FIRST_ATTESTED = /(v\d+\.\d+\.\d+) is the first release with an attestation/

const MIN_GH_VERSION = '2.83.0'
const GH_MINIMUM = /GitHub CLI (\d+\.\d+\.\d+) or later/g
const GH_INSTALL_DOCS = 'https://github.com/cli/cli#installation'
const VERIFY_HEADING = '## Verify the release before you run it'

const shellBlocks = (text) => [...text.matchAll(SHELL_BLOCK)].map(([, body]) => body)
const verifySection = () => SECURITY_DOC.split(/^(?=## )/m).find((section) => section.startsWith(VERIFY_HEADING)) ?? ''
const ghMinimums = (text) => [...new Set([...text.matchAll(GH_MINIMUM)].map(([, version]) => version))]
const walkthrough = () => shellBlocks(SECURITY_DOC).find((block) => block.includes(PINNED_SHA)) ?? ''

const fakeCommand = (dir, name, lines) => {
  writeFileSync(join(dir, name), [`#!${process.execPath}`, `const fs = require('node:fs')`, ...lines].join('\n'))
  chmodSync(join(dir, name), 0o755)
}

const runWalkthrough = ({ ghStatus, ghOutput }) => {
  const dir = freshDir()
  const log = join(dir, 'calls.jsonl')
  const record = `fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify([require('node:path').basename(process.argv[1]), ...process.argv.slice(2)]) + '\\n')`
  fakeCommand(dir, 'gh', [record, `process.stdout.write(${JSON.stringify(ghOutput)})`, `process.exit(${ghStatus})`])
  fakeCommand(dir, 'npx', [record])
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, FAKE_LOG: log }
  spawnSync('sh', ['-c', walkthrough()], { encoding: 'utf8', env })
  const calls = readFileSync(log, { encoding: 'utf8', flag: 'a+' }).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
  return { gh: calls.filter(([name]) => name === 'gh'), npx: calls.filter(([name]) => name === 'npx').map(([, ...args]) => args) }
}

test('the security doc walkthrough verifies the release of the package version', () => {
  const { gh } = runWalkthrough({ ghStatus: 0, ghOutput: `${ATTESTED_SHA}\n` })
  assert.deepEqual(gh.map((call) => call.slice(1, 6)), [['release', 'verify', PACKAGE_TAG, '-R', 'jeremywhiteford/repo-baseline']])
})

test('the security doc walkthrough runs a dry run at the commit that the attestation names', () => {
  const { npx } = runWalkthrough({ ghStatus: 0, ghOutput: `${ATTESTED_SHA}\n` })
  assert.deepEqual(npx, [[`github:jeremywhiteford/repo-baseline#${ATTESTED_SHA}`, 'owner/repo', '--dry-run']])
})

test('the security doc walkthrough does not start the CLI when the verification fails', () => {
  const { npx } = runWalkthrough({ ghStatus: 1, ghOutput: '' })
  assert.deepEqual(npx, [])
})

test('the security doc walkthrough does not start the CLI when the attestation names no commit', () => {
  const { npx } = runWalkthrough({ ghStatus: 0, ghOutput: '' })
  assert.deepEqual(npx, [])
})

test('the walkthrough command takes the tag that the walkthrough verifies', () => {
  const pinned = documentedInvocations(SECURITY_DOC).filter((invocation) => invocation.line.includes(PINNED_SHA))
  assert.deepEqual(pinned.map((invocation) => invocation.ref), [PACKAGE_TAG])
})

test('the security doc verify section names the minimum GitHub CLI version for release verification', () => {
  assert.deepEqual(ghMinimums(verifySection()), [MIN_GH_VERSION])
})

test('the release process names the same minimum GitHub CLI version as the security doc', () => {
  assert.deepEqual(ghMinimums(RELEASING), [MIN_GH_VERSION])
})

test('the security doc verify section shows how to check the installed GitHub CLI version', () => {
  const checks = shellBlocks(verifySection()).filter((block) => block.trim() === 'gh --version')
  assert.equal(checks.length, 1)
})

test('the security doc verify section links to the GitHub CLI install docs', () => {
  assert.ok(verifySection().includes(GH_INSTALL_DOCS), verifySection())
})

test('the security doc names the first release with an attestation', () => {
  assert.match(SECURITY_DOC, FIRST_ATTESTED)
})

test('only the security doc names the first release with an attestation', () => {
  const others = [RELEASING, ADR_RELEASES].filter((text) => FIRST_ATTESTED.test(text))
  assert.deepEqual(others, [])
})

test('the release process links to the security doc for the first release with an attestation', () => {
  assert.ok(RELEASING.includes(`](${VERIFY_LINK})`), RELEASING)
})
