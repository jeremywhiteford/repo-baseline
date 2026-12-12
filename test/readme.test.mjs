import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { KEEPABLE_SETTINGS } from '../src/settings.mjs'
import { currentDocPaths, docPaths, readDocs } from './pinned-cli.mjs'

const INSTALL_LINE = /^ *npx github:jeremywhiteford\/repo-baseline\S* .*$/m
const INSTALL_LINES = /^ *npx github:jeremywhiteford\/repo-baseline\S*.*$/gm
const CHECK_OPTION = '--check'
const DRY_RUN_OPTION = '--dry-run'
const ATTESTED_SHA_REF = 'repo-baseline#$SHA '

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const readText = (path) => readFileSync(join(ROOT, path), 'utf8')
const readme = () => readText('README.md')
const packageVersion = () => JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
const installLines = () => readme().match(INSTALL_LINES)
const REAL_RUN_DOC = 'docs/real-run.md'
const RECORDED_RELEASE = /release \[v(\d+\.\d+\.\d+)\]/

const sections = () => readme().split(/^(?=## )/m)
const realRun = () => readText(REAL_RUN_DOC)
const currentText = () => readDocs(ROOT, currentDocPaths(ROOT))

test('the first README install command requires no check that a fresh repo cannot report', () => {
  const [first] = readme().match(INSTALL_LINE)
  assert.equal(first.includes(CHECK_OPTION), false, first)
})

test('each install command in the docs outside the real run pins the tag of the package version', () => {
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
  '#documentation',
  'CONTRIBUTING.md',
]
const RELATIVE_LINK = /\]\((?!https?:)([^)]+)\)/g
const HEADING = /^#{1,6} (.+)$/gm

const intro = () => readme().split(/^## /m)[0]
const relativeLinks = (text) => [...text.matchAll(RELATIVE_LINK)].map(([, target]) => target)
const headingSlug = (heading) => heading.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-')
const headingAnchors = (path) => [...readText(path).matchAll(HEADING)].map(([, heading]) => headingSlug(heading))
const linkedPath = (from, file) => (file === '' ? from : normalize(join(dirname(from), file)))
const linkResolves = (from, target) => {
  const [file, fragment] = target.split('#')
  const path = linkedPath(from, file)
  if (!existsSync(join(ROOT, path))) return false
  return fragment === undefined || !path.endsWith('.md') || headingAnchors(path).includes(fragment)
}

test('the README links to each task start point before its first section', () => {
  const missing = TASK_LINKS.filter((target) => !relativeLinks(intro()).includes(target))
  assert.deepEqual(missing, [])
})

test('each relative link in the docs names a heading or a file that exists', () => {
  const broken = docPaths(ROOT).flatMap((path) =>
    relativeLinks(readText(path))
      .filter((target) => !linkResolves(path, target))
      .map((target) => `${path}: ${target}`),
  )
  assert.deepEqual(broken, [])
})

const DOCUMENTATION_HEADING = '## Documentation'
const README_DOCS = ['docs/what-it-changes.md', 'docs/existing-repos.md', 'docs/security.md', 'docs/real-run.md']

test('the README documentation section links to each doc of the README split', () => {
  const section = sections().find((part) => part.startsWith(`${DOCUMENTATION_HEADING}\n`)) ?? ''
  const targets = relativeLinks(section)
  assert.deepEqual(README_DOCS.filter((path) => !targets.includes(path)), [])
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

test('the docs do not name the retired example repo', () => {
  assert.equal(readDocs(ROOT, docPaths(ROOT)).includes(RETIRED_EXAMPLE_REPO), false)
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
  'docs/security.md#verify-the-release-before-you-run-it',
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
