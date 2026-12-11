import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import { KEEPABLE_SETTINGS } from '../src/settings.mjs'

const INSTALL_LINE = /^ *npx github:jeremywhiteford\/repo-baseline\S* .*$/m
const INSTALL_LINES = /^ *npx github:jeremywhiteford\/repo-baseline\S*.*$/gm
const CHECK_OPTION = '--check'
const DRY_RUN_OPTION = '--dry-run'
const ATTESTED_SHA_REF = 'repo-baseline#$SHA '

const readme = () => readFileSync(new URL('../README.md', import.meta.url), 'utf8')
const packageVersion = () => JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
const installLines = () => readme().match(INSTALL_LINES)
const REAL_RUN_HEADING = '## A real run'
const RECORDED_RELEASE = /release \[v(\d+\.\d+\.\d+)\]/

const sections = () => readme().split(/^(?=## )/m)
const realRun = () => sections().find((section) => section.startsWith(REAL_RUN_HEADING))
const currentText = () => sections().filter((section) => !section.startsWith(REAL_RUN_HEADING)).join('')

test('the first README install command requires no check that a fresh repo cannot report', () => {
  const [first] = readme().match(INSTALL_LINE)
  assert.equal(first.includes(CHECK_OPTION), false, first)
})

test('each README install command outside the real run pins the tag of the package version', () => {
  const tag = `npx github:jeremywhiteford/repo-baseline#v${packageVersion()} `
  const unpinned = currentText()
    .match(INSTALL_LINES)
    .filter((line) => !line.trim().startsWith(tag) && !line.includes(ATTESTED_SHA_REF))
  assert.deepEqual(unpinned, [])
})

test('the README shows a dry run before the first command that changes a repo', () => {
  const lines = installLines()
  const firstDryRun = lines.findIndex((line) => line.includes(DRY_RUN_OPTION))
  const firstApply = lines.findIndex((line) => !line.includes(DRY_RUN_OPTION))
  assert.ok(firstDryRun !== -1 && firstDryRun < firstApply, lines[firstApply])
})

const TASK_LINKS = [
  '#quickstart-for-a-new-repo',
  '#quickstart-for-an-existing-repo',
  'COMPATIBILITY.md',
  '#engineering-decisions',
  'CONTRIBUTING.md',
]
const RELATIVE_LINK = /\]\((?!https?:)([^)]+)\)/g
const HEADING = /^#{1,6} (.+)$/gm

const intro = () => readme().split(/^## /m)[0]
const relativeLinks = (text) => [...text.matchAll(RELATIVE_LINK)].map(([, target]) => target)
const headingSlug = (heading) => heading.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-')
const headingAnchors = () => [...readme().matchAll(HEADING)].map(([, heading]) => `#${headingSlug(heading)}`)
const withoutFragment = (target) => target.split('#')[0]
const linkResolves = (target) =>
  target.startsWith('#')
    ? headingAnchors().includes(target)
    : existsSync(new URL(`../${withoutFragment(target)}`, import.meta.url))

test('the README links to each task start point before its first section', () => {
  const missing = TASK_LINKS.filter((target) => !relativeLinks(intro()).includes(target))
  assert.deepEqual(missing, [])
})

test('each relative README link names a heading or a file that exists', () => {
  const broken = relativeLinks(readme()).filter((target) => !linkResolves(target))
  assert.deepEqual(broken, [])
})

test('each command in the real run pins the release that the real run records', () => {
  const [, recorded] = realRun().match(RECORDED_RELEASE)
  const tag = `npx github:jeremywhiteford/repo-baseline#v${recorded} `
  const other = realRun().match(INSTALL_LINES).filter((line) => !line.trim().startsWith(tag))
  assert.deepEqual(other, [])
})

const DEMO_REPO = 'jeremywhiteford/repo-baseline-demo'
const RETIRED_EXAMPLE_REPO = 'jeremywhiteford/repo-baseline-example'
const NAMED_REPO = /jeremywhiteford\/repo-baseline-[a-z]+/g

test('the real run names only the demo repo', () => {
  const repos = [...new Set(realRun().match(NAMED_REPO))]
  assert.deepEqual(repos, [DEMO_REPO])
})

test('the README does not name the retired example repo', () => {
  assert.equal(readme().includes(RETIRED_EXAMPLE_REPO), false)
})

const REPO_URL = 'https://github.com/jeremywhiteford/repo-baseline'
const BADGE = /\[!\[([^\]]*)\]\((https:[^)]+)\)\]\(([^)]+)\)/g
const EXPECTED_BADGES = [
  {
    image: `${REPO_URL}/actions/workflows/tests.yml/badge.svg?branch=main`,
    link: `${REPO_URL}/actions/workflows/tests.yml?query=branch%3Amain`,
  },
  {
    image: 'https://img.shields.io/github/v/release/jeremywhiteford/repo-baseline',
    link: `${REPO_URL}/releases/latest`,
  },
  {
    image: 'https://img.shields.io/github/license/jeremywhiteford/repo-baseline',
    link: 'LICENSE',
  },
]

const introBlocks = () => intro().split(/\n{2,}/).map((block) => block.trim())
const badges = (text) => [...text.matchAll(BADGE)].map(([, alt, image, link]) => ({ alt, image, link }))

test('the README shows the tests, release and licence badges in one row under the title', () => {
  const [, row] = introBlocks()
  assert.deepEqual(
    badges(row).map(({ image, link }) => ({ image, link })),
    EXPECTED_BADGES,
  )
})

test('each README badge has alt text', () => {
  const [, row] = introBlocks()
  const named = badges(row).filter(({ alt }) => alt.trim().length > 0)
  assert.equal(named.length, EXPECTED_BADGES.length, row)
})

test('the README description stays the first paragraph after the badge row', () => {
  const [, , description] = introBlocks()
  assert.ok(description.startsWith('One command gives a GitHub repo'), description)
})

const TRUST_HEADING = '## Trust and verification'
const FIRST_COMMAND_BLOCK = '```sh'
const TRUST_LINKS = [
  '#run-the-tests',
  `${REPO_URL}/releases`,
  '#verify-the-release-before-you-run-it',
  'COMPATIBILITY.md',
  'SECURITY.md',
]
const ANY_LINK = /\]\(([^)]+)\)/g

const trustSection = () => sections().find((section) => section.startsWith(TRUST_HEADING))
const linkTargets = (text) => [...text.matchAll(ANY_LINK)].map(([, target]) => target)

test('the README trust section comes before the first command', () => {
  const text = readme()
  const trust = text.indexOf(`${TRUST_HEADING}\n`)
  assert.ok(trust !== -1 && trust < text.indexOf(FIRST_COMMAND_BLOCK), `missing or late: ${TRUST_HEADING}`)
})

test('the README trust section has no command block', () => {
  assert.equal(trustSection()?.includes('```'), false)
})

test('the README trust section links to the tests, release evidence, compatibility results and reporting steps', () => {
  const targets = linkTargets(trustSection() ?? '')
  const missing = TRUST_LINKS.filter((target) => !targets.includes(target))
  assert.deepEqual(missing, [])
})

const KEEP_ROW = /^\| `--keep <setting>` \|.*$/m

test('the README options table names each setting that --keep accepts', () => {
  const [row] = readme().match(KEEP_ROW)
  assert.deepEqual(KEEPABLE_SETTINGS.filter((setting) => !row.includes(`\`${setting}\``)), [])
})

const CHANGE_LABELS = ['**Merge rules.**', '**Settings.**', '**Files.**']

test('the README intro names each kind of change that a run makes', () => {
  const missing = CHANGE_LABELS.filter((label) => !intro().includes(`- ${label}`))
  assert.deepEqual(missing, [])
})

test('the README intro says that a required check for the app tests comes from the target repo', () => {
  assert.match(intro(), /CI workflow of your repo[^\n]*`--check`/)
})

test('the README intro has no command block', () => {
  assert.equal(intro().includes('```'), false)
})

const DECISIONS_HEADING = '## Engineering decisions'
const DECISION_LINKS = [
  'AGENTS.md#guarantees',
  'COMPATIBILITY.md#results',
  `${REPO_URL}/actions/workflows/integration.yml`,
  'RELEASING.md#immutable-releases-and-attestations',
  '#verify-the-release-before-you-run-it',
  '#run-it-again',
  '#run-the-tests',
]
const DRY_RUN_BOUNDARY = 'if (options.dryRun) return'
const SOURCE_LINE_LINK = /\[`([^`]+)`\]\(https:\/\/github\.com\/jeremywhiteford\/repo-baseline\/blob\/([^/]+)\/(src\/[^)#]+)#L(\d+)\)/g
const ROOT = new URL('..', import.meta.url).pathname

const decisions = () => sections().find((section) => section.startsWith(`${DECISIONS_HEADING}\n`)) ?? ''
const decisionItems = () => decisions().split('\n').filter((line) => line.startsWith('- '))
const sourceLinks = () => [...readme().matchAll(SOURCE_LINE_LINK)].map(([link, code, ref, path, line]) => ({ link, code, ref, path, line: Number(line) }))
const hasTag = (ref) => spawnSync('git', ['-C', ROOT, 'rev-parse', '--verify', '--quiet', `refs/tags/${ref}`]).status === 0
const lineAtTag = (ref, path, line) => spawnSync('git', ['-C', ROOT, 'show', `${ref}:${path}`], { encoding: 'utf8' }).stdout.split('\n')[line - 1] ?? ''
const namesItsLine = ({ code, ref, path, line }) => lineAtTag(ref, path, line).includes(code.replace(/\(\)$/, ''))

test('the README engineering decisions section links to the evidence of each decision', () => {
  const targets = linkTargets(decisions())
  const missing = DECISION_LINKS.filter((target) => !targets.includes(target))
  assert.deepEqual(missing, [])
})

test('each README engineering decision gives a trade-off and a link', () => {
  const items = decisionItems()
  const incomplete = items.filter((item) => !item.includes('Trade-off:') || linkTargets(item).length === 0)
  assert.ok(items.length >= 7, `${items.length} decisions`)
  assert.deepEqual(incomplete, [])
})

test('the README links the dry run boundary in src/run.mjs', () => {
  const boundary = sourceLinks().filter(({ code, path }) => code === DRY_RUN_BOUNDARY && path === 'src/run.mjs')
  assert.equal(boundary.length, 1, DRY_RUN_BOUNDARY)
})

test('each README link to a source line uses the tag of the package version', () => {
  const links = sourceLinks()
  const other = links.filter(({ ref }) => ref !== `v${packageVersion()}`).map(({ link }) => link)
  assert.ok(links.length > 0)
  assert.deepEqual(other, [])
})

test('each README link to a source line points to the code that the link names at its tag', (t) => {
  const tagged = sourceLinks().filter(({ ref }) => hasTag(ref))
  if (tagged.length === 0) return t.skip('The release tag is not in the local clone. Run git fetch --tags.')
  assert.deepEqual(tagged.filter((link) => !namesItsLine(link)).map(({ link }) => link), [])
})
