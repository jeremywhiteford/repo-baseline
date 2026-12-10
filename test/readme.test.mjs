import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const INSTALL_LINE = /^ *npx github:jeremywhiteford\/repo-baseline\S* .*$/m
const INSTALL_LINES = /^ *npx github:jeremywhiteford\/repo-baseline\S*.*$/gm
const CHECK_OPTION = '--check'
const DRY_RUN_OPTION = '--dry-run'

const readme = () => readFileSync(new URL('../README.md', import.meta.url), 'utf8')
const packageVersion = () => JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
const installLines = () => readme().match(INSTALL_LINES)

test('the first README install command requires no check that a fresh repo cannot report', () => {
  const [first] = readme().match(INSTALL_LINE)
  assert.equal(first.includes(CHECK_OPTION), false, first)
})

test('each README install command pins the tag of the package version', () => {
  const tag = `npx github:jeremywhiteford/repo-baseline#v${packageVersion()} `
  const unpinned = installLines().filter((line) => !line.trim().startsWith(tag))
  assert.deepEqual(unpinned, [])
})

test('the README shows a dry run before the first command that changes a repo', () => {
  const lines = installLines()
  const firstDryRun = lines.findIndex((line) => line.includes(DRY_RUN_OPTION))
  const firstApply = lines.findIndex((line) => !line.includes(DRY_RUN_OPTION))
  assert.ok(firstDryRun !== -1 && firstDryRun < firstApply, lines[firstApply])
})

const TASK_LINKS = ['#quickstart-for-a-new-repo', '#quickstart-for-an-existing-repo', 'CONTRIBUTING.md']
const RELATIVE_LINK = /\]\((?!https?:)([^)]+)\)/g
const HEADING = /^#{1,6} (.+)$/gm

const intro = () => readme().split(/^## /m)[0]
const relativeLinks = (text) => [...text.matchAll(RELATIVE_LINK)].map(([, target]) => target)
const headingSlug = (heading) => heading.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-')
const headingAnchors = () => [...readme().matchAll(HEADING)].map(([, heading]) => `#${headingSlug(heading)}`)
const linkResolves = (target) =>
  target.startsWith('#') ? headingAnchors().includes(target) : existsSync(new URL(`../${target}`, import.meta.url))

test('the README links to each task start point before its first section', () => {
  const missing = TASK_LINKS.filter((target) => !relativeLinks(intro()).includes(target))
  assert.deepEqual(missing, [])
})

test('each relative README link names a heading or a file that exists', () => {
  const broken = relativeLinks(readme()).filter((target) => !linkResolves(target))
  assert.deepEqual(broken, [])
})
