import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { test } from 'node:test'

const ROOT = new URL('..', import.meta.url).pathname
const ADR_DIR = join(ROOT, 'docs/adr')
const ADR_FILE = /^\d{4}-[a-z0-9-]+\.md$/
const ADR_COUNT = 12
const DRY_RUN_ADR = '0001-dry-run-stops-before-first-write.md'
const DRY_RUN_BOUNDARY = 'if (options.dryRun) return'
const DATE_LINE = /^Date: \d{4}-\d{2}-\d{2}$/m
const STATUS_LINE = /^Status: (Accepted|Proposed|Superseded|Deprecated)/m
const CONSEQUENCES_HEADING = '## Consequences'
const EVIDENCE_HEADING = '## Evidence'
const ANY_LINK = /\]\(([^)]+)\)/g
const RELATIVE_LINK = /\]\((?!https?:)([^)]+)\)/g
const HEADING = /^#{1,6} (.+)$/gm
const SOURCE_LINE_LINK = /\[`([^`]+)`\]\(https:\/\/github\.com\/jeremywhiteford\/repo-baseline\/blob\/([^/]+)\/(src\/[^)#]+)#L(\d+)\)/g

const read = (path) => readFileSync(path, 'utf8')
const adrNames = () => readdirSync(ADR_DIR).filter((name) => ADR_FILE.test(name)).sort()
const docs = () => readdirSync(ADR_DIR).filter((name) => name.endsWith('.md')).map((name) => ({ name, path: join(ADR_DIR, name), text: read(join(ADR_DIR, name)) }))
const adrs = () => docs().filter(({ name }) => ADR_FILE.test(name))
const section = (text, heading) => text.split(/^(?=## )/m).find((part) => part.startsWith(`${heading}\n`)) ?? ''
const linkTargets = (text) => [...text.matchAll(ANY_LINK)].map(([, target]) => target)
const relativeLinks = (text) => [...text.matchAll(RELATIVE_LINK)].map(([, target]) => target)
const headingSlug = (heading) => heading.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-')
const headingAnchors = (text) => [...text.matchAll(HEADING)].map(([, heading]) => headingSlug(heading))

const linkResolves = (from, target) => {
  const [file, anchor] = target.split('#')
  const path = file ? join(dirname(from), file) : from
  if (!existsSync(path)) return false
  return !anchor || headingAnchors(read(path)).includes(anchor)
}

const sourceLinks = (text) => [...text.matchAll(SOURCE_LINE_LINK)].map(([link, code, ref, path, line]) => ({ link, code, ref, path, line: Number(line) }))
const hasTag = (ref) => spawnSync('git', ['-C', ROOT, 'rev-parse', '--verify', '--quiet', `refs/tags/${ref}`]).status === 0
const lineAtTag = (ref, path, line) => spawnSync('git', ['-C', ROOT, 'show', `${ref}:${path}`], { encoding: 'utf8' }).stdout.split('\n')[line - 1] ?? ''
const namesItsLine = ({ code, ref, path, line }) => lineAtTag(ref, path, line).includes(code.replace(/\(\)$/, ''))

test('the ADR folder has one numbered ADR for each engineering decision', () => {
  const numbers = adrNames().map((name) => Number(name.slice(0, 4)))
  assert.deepEqual(numbers, Array.from({ length: ADR_COUNT }, (_, index) => index + 1))
})

test('the ADR index links to each ADR', () => {
  const targets = linkTargets(read(join(ADR_DIR, 'README.md')))
  assert.deepEqual(adrNames().filter((name) => !targets.includes(name)), [])
})

test('each ADR has a status, a date, a consequence and at least one evidence link', () => {
  const incomplete = adrs()
    .filter(({ text }) => !STATUS_LINE.test(text) || !DATE_LINE.test(text) || section(text, CONSEQUENCES_HEADING).trim() === CONSEQUENCES_HEADING || linkTargets(section(text, EVIDENCE_HEADING)).length === 0)
    .map(({ name }) => name)
  assert.deepEqual(incomplete, [])
})

test('each relative link in docs/adr names a file or heading that exists', () => {
  const broken = docs().flatMap(({ path, text }) => relativeLinks(text).filter((target) => !linkResolves(path, target)).map((target) => `${relative(ROOT, path)}: ${target}`))
  assert.deepEqual(broken, [])
})

test('the dry run ADR links the dry run boundary in src/run.mjs', () => {
  const boundary = sourceLinks(read(join(ADR_DIR, DRY_RUN_ADR))).filter(({ code, path }) => code === DRY_RUN_BOUNDARY && path === 'src/run.mjs')
  assert.equal(boundary.length, 1, DRY_RUN_BOUNDARY)
})

test('each ADR link to a source line points to the code that the link names at its tag', (t) => {
  const links = adrs().flatMap(({ text }) => sourceLinks(text))
  const tagged = links.filter(({ ref }) => hasTag(ref))
  assert.ok(links.length > 0)
  if (tagged.length === 0) return t.skip('The release tag is not in the local clone. Run git fetch --tags.')
  assert.deepEqual(tagged.filter((link) => !namesItsLine(link)).map(({ link }) => link), [])
})
