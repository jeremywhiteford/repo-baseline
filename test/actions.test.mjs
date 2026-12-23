import assert from 'node:assert/strict'
import { test } from 'node:test'

import { actionReferences, actionViolations, describeViolation } from '../src/actions.mjs'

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

test('names the owner as the cause for a pinned action that GitHub does not own', () => {
  assert.equal(describeViolation(`tj-actions/changed-files@${SHA}`), `tj-actions/changed-files@${SHA} (not owned by GitHub)`)
})

test('names the pin as the cause for an unpinned action that GitHub owns', () => {
  assert.equal(describeViolation('actions/checkout@v4'), 'actions/checkout@v4 (not pinned to a full commit SHA)')
})

test('names both causes for an unpinned action that GitHub does not own', () => {
  assert.equal(describeViolation('third/party@v1'), 'third/party@v1 (not pinned to a full commit SHA, not owned by GitHub)')
})

const workflowWith = (steps) => `on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n${steps}`

test('finds an action reference in a block mapping step where uses is not the first key', () => {
  const workflow = workflowWith('      - name: Changed files\n        uses: third/party@v1\n')
  assert.deepEqual(actionReferences(workflow), ['third/party@v1'])
})

test('finds an action reference in a flow mapping step', () => {
  assert.deepEqual(actionReferences(workflowWith('      - { uses: third/party@v1 }\n')), ['third/party@v1'])
})

test('finds an action reference in a flow mapping step with other keys', () => {
  assert.deepEqual(actionReferences(workflowWith('      - {name: Changed files, uses: third/party@v1, with: {depth: 1}}\n')), ['third/party@v1'])
})

test('finds action references in a flow sequence of steps', () => {
  const workflow = 'on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps: [{uses: third/party@v1}, {uses: other/party@v2}]\n'
  assert.deepEqual(actionReferences(workflow), ['third/party@v1', 'other/party@v2'])
})

test('finds an action reference under a double-quoted uses key', () => {
  assert.deepEqual(actionReferences(workflowWith('      - "uses": third/party@v1\n')), ['third/party@v1'])
})

test('finds an action reference under a single-quoted uses key', () => {
  assert.deepEqual(actionReferences(workflowWith("      - 'uses': third/party@v1\n")), ['third/party@v1'])
})

test('finds a reusable workflow reference on a job', () => {
  const workflow = `on: push\njobs:\n  call:\n    uses: org/shared/.github/workflows/ci.yml@v1\n`
  assert.deepEqual(actionReferences(workflow), ['org/shared/.github/workflows/ci.yml@v1'])
})

test('ignores uses-like lines inside the shell text of a run step', () => {
  const workflow = workflowWith(`      - uses: actions/checkout@${SHA}\n      - run: |\n          cat <<YAML > out.yml\n          - uses: third/party@v1\n          YAML\n`)
  assert.deepEqual(actionReferences(workflow), [`actions/checkout@${SHA}`])
})

test('finds an action reference in a flow mapping step of a composite action', () => {
  const action = 'name: Setup\nruns:\n  using: composite\n  steps:\n    - {uses: third/party@v1}\n'
  assert.deepEqual(actionReferences(action), ['third/party@v1'])
})

test('finds an action reference in a workflow with CRLF or CR line endings', () => {
  const lines = ['on: push', 'jobs:', '  a:', '    runs-on: x', '    steps:', '      - uses: x/y@v1', '']
  for (const ending of ['\r\n', '\r']) assert.deepEqual(actionReferences(lines.join(ending)), ['x/y@v1'], JSON.stringify(ending))
})

test('deduplicates action references expanded from aliases', () => {
  const workflow = `step: &step\n  uses: third/party@v1\none: *step\ntwo: *step\n`
  assert.deepEqual(actionReferences(workflow), ['third/party@v1'])
})

test('rejects a workflow with nested aliases before it reads the expanded nodes', () => {
  const lines = ['a0: &a0 [x, x, x, x, x, x, x, x, x]', ...Array.from({ length: 8 }, (_, index) => `a${index + 1}: &a${index + 1} [${Array(9).fill(`*a${index}`).join(', ')}]`)]
  const start = performance.now()
  assert.throws(() => actionReferences(`${lines.join('\n')}\n`), SyntaxError)
  assert.ok(performance.now() - start < 1000)
})
