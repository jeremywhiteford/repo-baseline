import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { HELP, USAGE } from '../src/args.mjs'

const BIN = fileURLToPath(new URL('../bin/repo-baseline.mjs', import.meta.url))
const HELP_FLAGS = ['--help', '-h']

const recordingGh = () => {
  const dir = mkdtempSync(join(tmpdir(), 'help-gh-'))
  const marker = join(dir, 'called')
  writeFileSync(join(dir, 'gh'), `#!/bin/sh\ntouch '${marker}'\nexit 1\n`)
  chmodSync(join(dir, 'gh'), 0o755)
  return { dir, marker }
}

const runBin = (flag) => {
  const { dir, marker } = recordingGh()
  const result = spawnSync(process.execPath, [BIN, flag], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } })
  return { ...result, calledGh: existsSync(marker) }
}

for (const flag of HELP_FLAGS) {
  test(`prints the help for ${flag}`, () => {
    assert.equal(runBin(flag).stdout, `${HELP}\n`)
  })

  test(`exits with success for ${flag}`, () => {
    assert.equal(runBin(flag).status, 0)
  })

  test(`calls no gh for ${flag}`, () => {
    assert.equal(runBin(flag).calledGh, false)
  })
}

for (const flag of [...HELP_FLAGS, '--version']) {
  test(`the usage names ${flag}`, () => {
    assert.ok(USAGE.split(/[\s|[\]]+/).includes(flag), USAGE)
  })
}

const OPTION = /--[a-z-]+/g
const README_OPTIONS = 'https://github.com/jeremywhiteford/repo-baseline#options'

test('the help starts with the usage', () => {
  assert.ok(HELP.startsWith(`${USAGE}\n`), HELP)
})

test('the help gives a line that describes each option of the usage', () => {
  const described = HELP.slice(USAGE.length).split('\n').map((line) => line.trim().split(/\s/)[0].replace(/,$/, ''))
  for (const option of new Set(USAGE.match(OPTION))) assert.ok(described.includes(option), option)
})

test('the help says that a run without --dry-run writes to the repo after the prompt', () => {
  assert.match(HELP, /without --dry-run.*writes to the repo.*after/s)
})

test('the help links the options table of the README', () => {
  assert.ok(HELP.includes(README_OPTIONS), HELP)
})
