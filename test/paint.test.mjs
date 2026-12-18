import assert from 'node:assert/strict'
import { test } from 'node:test'

import { paint, wantsColour } from '../src/paint.mjs'

const BOLD_YELLOW = '\x1b[1;33m'
const BOLD_RED = '\x1b[1;31m'
const BOLD = '\x1b[1m'
const YELLOW = '\x1b[33m'
const RESET = '\x1b[0m'

test('paints the changes heading in bold yellow', () => {
  assert.equal(paint('Changes to octo/app:'), `${BOLD_YELLOW}Changes to octo/app:${RESET}`)
})

test('paints the warnings heading in bold red', () => {
  assert.equal(paint('Warnings:'), `${BOLD_RED}Warnings:${RESET}`)
})

test('paints the notes heading in bold', () => {
  assert.equal(paint('Notes:'), `${BOLD}Notes:${RESET}`)
})

test('paints the number of a numbered change in yellow', () => {
  assert.equal(paint('  2. Turn on auto-merge'), `  ${YELLOW}2.${RESET} Turn on auto-merge`)
})

test('leaves any other line as it is', () => {
  assert.equal(paint('     rule deletion'), '     rule deletion')
})

test('wants colour on a terminal with no NO_COLOR value', () => {
  assert.equal(wantsColour({ isTerminal: true, env: {} }), true)
})

test('wants no colour when NO_COLOR has a value', () => {
  assert.equal(wantsColour({ isTerminal: true, env: { NO_COLOR: '1' } }), false)
})

test('wants no colour when the output is not a terminal', () => {
  assert.equal(wantsColour({ isTerminal: false, env: {} }), false)
})
