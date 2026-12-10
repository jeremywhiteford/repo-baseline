import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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
