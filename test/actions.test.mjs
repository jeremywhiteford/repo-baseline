import assert from 'node:assert/strict'
import { test } from 'node:test'

import { actionReferences, actionViolations } from '../src/actions.mjs'

const SHA = 'a'.repeat(40)

test('finds every action reference in a workflow, quoted or not', () => {
  const workflow = `steps:\n  - uses: actions/checkout@v4\n  - uses: "github/codeql-action/init@${SHA}" # v3\n`
  assert.deepEqual(actionReferences(workflow), ['actions/checkout@v4', `github/codeql-action/init@${SHA}`])
})

test('accepts GitHub-owned actions pinned to a full SHA and local actions', () => {
  assert.deepEqual(actionViolations([`actions/checkout@${SHA}`, `github/codeql-action/init@${SHA}`, './.github/actions/setup']), [])
})

test('reports actions pinned to a tag or a short SHA', () => {
  assert.deepEqual(actionViolations(['actions/checkout@v4', 'actions/checkout@abc1234']), [
    'actions/checkout@v4',
    'actions/checkout@abc1234',
  ])
})

test('reports actions from other owners even when pinned', () => {
  assert.deepEqual(actionViolations([`tj-actions/changed-files@${SHA}`, `docker://alpine:3`]), [
    `tj-actions/changed-files@${SHA}`,
    'docker://alpine:3',
  ])
})
