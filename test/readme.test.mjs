import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const INSTALL_LINE = /^ *npx github:jeremywhiteford\/repo-baseline\S* .*$/m
const CHECK_OPTION = '--check'

const readme = () => readFileSync(new URL('../README.md', import.meta.url), 'utf8')

test('the first README install command requires no check that a fresh repo cannot report', () => {
  const [first] = readme().match(INSTALL_LINE)
  assert.equal(first.includes(CHECK_OPTION), false, first)
})
