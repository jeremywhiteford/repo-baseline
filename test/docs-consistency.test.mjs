import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const ROOT = new URL('../', import.meta.url)
const SETTING_NAME = /review thread resolution/gi
const TERM_DOCS = ['AGENTS.md', 'docs/existing-repos.md', 'docs/what-it-changes.md']
const KEEP_REBASE_LINK = '](#keep-rebase-merge)'
const MAINTAINER_HEADINGS = ['## Steps for an existing repo', '## Check a new release']

const readText = (path) => readFileSync(new URL(path, ROOT), 'utf8')
const sections = (path) => readText(path).split(/^(?=## )/m)
const section = (path, heading) => sections(path).find((part) => part.startsWith(`${heading}\n`)) ?? ''
const subsection = (path, heading) => readText(path).split(/^(?=##+ )/m).find((part) => part.startsWith(`${heading}\n`)) ?? ''
const intro = (path) => readText(path).split(/^## /m)[0]
const links = (text, target) => text.includes(`](${target})`)

test('the README intro names the solo developer and the team admin and no agency', () => {
  assert.equal(intro('README.md').includes('agency'), false)
})

test('the contributor guide names the function that counts a title job in any workflow', () => {
  assert.match(section('CONTRIBUTING.md', '## How a run works'), /`titlePlan\(\)`/)
})

test('the recovery step for a merged baseline PR gives a command that finds the merged PR', () => {
  assert.match(section('RECOVERY.md', '## 9. Revert the baseline PR after it merges'), /state=closed/)
})

test('the contributor guide links to the release steps, the agents guide and the integration scenarios', () => {
  const missing = ['RELEASING.md', 'AGENTS.md', 'test/integration/README.md'].filter((target) => !links(readText('CONTRIBUTING.md'), target))
  assert.deepEqual(missing, [])
})

test('the README links to the recovery runbook before the quickstart for an existing repo', () => {
  const before = readText('README.md').split('## Quickstart for an existing repo')[0]
  assert.equal(links(before, 'RECOVERY.md'), true)
})

test('the README says which plan lines to fix before the real run', () => {
  assert.match(section('README.md', '## Quickstart for an existing repo'), /2\. Fix each problem that these plan lines name[^]*`These workflows have no permissions: block`[^]*`These workflows look like they push to the default branch`/)
})

test('each claim that squash merge is the only method links to keep rebase merge', () => {
  const claims = readText('docs/what-it-changes.md').split('\n').filter((line) => /[Ss]quash merge (is the )?only/.test(line))
  assert.ok(claims.length > 0)
  assert.deepEqual(claims.filter((line) => !line.includes(KEEP_REBASE_LINK)), [])
})

test('the docs give the review thread resolution setting one name', () => {
  const other = TERM_DOCS.filter((path) => /conversation|thread resolution/.test(readText(path).replaceAll(SETTING_NAME, '')))
  assert.deepEqual(other, [])
})

test('the docs say that the up-to-date rule makes a PR update its branch', () => {
  assert.equal(readText('docs/existing-repos.md').includes('update its branch'), true)
})

test('the compatibility results name the Node version of the integration runs', () => {
  assert.match(readText('COMPATIBILITY.md'), /Integration[^\n]*Node 24/)
})

test('the compatibility results use only plan names that the results define', () => {
  assert.equal(readText('COMPATIBILITY.md').includes('Personal plan with private rulesets'), false)
})

test('the maintainer steps are in the release steps and not in the compatibility results', () => {
  const misplaced = MAINTAINER_HEADINGS.filter((heading) => readText('COMPATIBILITY.md').includes(`${heading}\n`) || !readText('RELEASING.md').includes(`${heading}\n`))
  assert.deepEqual(misplaced, [])
})

test('the release steps do not use start to mean point to or run', () => {
  assert.doesNotMatch(readText('RELEASING.md'), /starts the (same commit|release)/)
})

test('the agents guide names the fake gh and the suite time', () => {
  const guide = readText('AGENTS.md')
  assert.ok(guide.includes('[test/fake-gh.mjs](test/fake-gh.mjs)') && guide.includes('140 s'))
})

test('the integration guide gives the environment secret outside the classic token section', () => {
  assert.equal(subsection('test/integration/README.md', '### A classic token').includes('`integration` environment'), false)
})

test('the plan then apply ADR does not say that the command reads each value one time', () => {
  assert.equal(readText('docs/adr/0002-plan-then-apply.md').includes('one time'), false)
})

test('the rerun ADR says what reset drops', () => {
  assert.match(section('docs/adr/0003-rerun-keeps-your-settings.md', '## Consequences'), /bypass actors/)
})

test('the live runs ADR says that the compatibility results keep only the latest result', () => {
  assert.match(readText('docs/adr/0006-live-runs-on-real-repos.md'), /latest result/)
})

test('the security doc limits the tag guarantee to the time the tag ruleset is active', () => {
  assert.match(section('docs/security.md', '## Pin the version'), /[Ww]hile the [^.]*ruleset is active/)
})
