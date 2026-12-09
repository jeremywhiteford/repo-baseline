import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

import { TYPES, isConventionalTitle } from '../.github/scripts/check-conventional-title.mjs'

const script = new URL('../.github/scripts/check-conventional-title.mjs', import.meta.url)

test('accepts each supported type, optional scopes, and breaking changes', () => {
  for (const type of TYPES) {
    for (const suffix of ['', '(hero)', '!', '(platform)!']) {
      assert.equal(isConventionalTitle(`${type}${suffix}: describe the change`), true)
    }
  }
})

test('rejects malformed titles and empty descriptions', () => {
  for (const title of [undefined, '', 'Update README', 'Feat: add a layout', 'unknown: add a layout',
    'feat:add a layout', 'feat: ', 'feat:  ', 'feat(): add a layout', 'feat(hero: add a layout',
    'feat: add a layout\n', 'feat: add a layout\r', 'feat: add a layout\nsecond line', 'fix: change\rtext']) {
    assert.equal(isConventionalTitle(title), false, String(title))
  }
})

test('the command reports invalid titles with a failing exit code', () => {
  const result = spawnSync(process.execPath, [script.pathname, 'Update README'], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Use <type>/)
})

test('the command accepts the PR title from the environment without executing it', () => {
  const result = spawnSync(process.execPath, [script.pathname], {
    env: { ...process.env, PR_TITLE: 'docs: explain `commands` and $(examples)' },
    encoding: 'utf8',
  })
  assert.equal(result.status, 0)
  assert.equal(result.stderr, '')
})
