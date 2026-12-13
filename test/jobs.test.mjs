import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

import { hasMergeGroupTrigger, hasPullRequestTrigger, jobNames } from '../src/jobs.mjs'
import { TITLE_CHECK } from '../src/settings.mjs'

const workflow = (jobs) => `name: Conventional Commits\n\non: pull_request\n\njobs:\n${jobs}`

test('uses the name of each job', () => {
  const text = workflow('  title:\n    name: Conventional Commits\n    runs-on: ubuntu-latest\n  lint:\n    name: Lint\n')
  assert.deepEqual(jobNames(text), ['Conventional Commits', 'Lint'])
})

test('uses the job key when a job has no name', () => {
  assert.deepEqual(jobNames(workflow('  lint:\n    runs-on: ubuntu-latest\n')), ['lint'])
})

test('ignores the workflow name', () => {
  assert.equal(jobNames(workflow('  lint:\n    runs-on: ubuntu-latest\n')).includes('Conventional Commits'), false)
})

test('ignores the name of a step', () => {
  const text = workflow('  lint:\n    steps:\n      - name: Conventional Commits\n')
  assert.deepEqual(jobNames(text), ['lint'])
})

test('strips quotes and a trailing comment from a job name', () => {
  const text = workflow(`  a:\n    name: 'Conventional Commits' # title\n  b:\n    name: "Lint"\n  c:\n    name: Tests # unit\n`)
  assert.deepEqual(jobNames(text), ['Conventional Commits', 'Lint', 'Tests'])
})

test('reads no jobs from a file with no jobs block', () => {
  assert.deepEqual(jobNames('name: x\non: push\n'), [])
})

test('finds the title check job in the template workflow', () => {
  const text = readFileSync(new URL('../.github/workflows/conventional-commits.yml', import.meta.url), 'utf8')
  assert.ok(jobNames(text).includes(TITLE_CHECK))
})

const triggered = (on) => `name: CI\n${on}\njobs:\n  test:\n    runs-on: ubuntu-latest\n`

test('finds the merge_group trigger in each form of the on key', () => {
  const forms = ['on: merge_group', 'on: [pull_request, merge_group]', 'on:\n  pull_request:\n  merge_group:', 'on:\n  - push\n  - merge_group', '"on":\n  merge_group:\n    types: [checks_requested]']
  for (const on of forms) assert.equal(hasMergeGroupTrigger(triggered(on)), true, on)
})

test('finds no merge_group trigger in a workflow without it', () => {
  for (const on of ['on: [pull_request, push]', 'on:\n  pull_request:\n  push:', 'on: pull_request\nenv:\n  merge_group: x']) {
    assert.equal(hasMergeGroupTrigger(triggered(on)), false, on)
  }
})

test('finds the merge_group trigger in the template title workflow', () => {
  const text = readFileSync(new URL('../.github/workflows/conventional-commits.yml', import.meta.url), 'utf8')
  assert.equal(hasMergeGroupTrigger(text), true)
})

test('finds the pull_request trigger in each form of the on key', () => {
  const forms = ['on: pull_request', 'on: [push, pull_request]', 'on:\n  pull_request:\n    types: [opened, edited]', 'on:\n  - push\n  - pull_request_target', '"on":\n  pull_request_target:']
  for (const on of forms) assert.equal(hasPullRequestTrigger(triggered(on)), true, on)
})

test('finds no pull_request trigger in a workflow without it', () => {
  for (const on of ['on: push', 'on: [push, schedule]', 'on:\n  push:\n  merge_group:', 'on: push\nenv:\n  pull_request: x']) {
    assert.equal(hasPullRequestTrigger(triggered(on)), false, on)
  }
})

test('reads the job names of a workflow with CRLF line endings', () => {
  const text = workflow(`  a:\n    name: "Lint"\n  b:\n    name: Tests # unit\n`).replaceAll('\n', '\r\n')
  assert.deepEqual(jobNames(text), ['Lint', 'Tests'])
})

test('finds the triggers of a workflow with CRLF line endings', () => {
  const text = triggered('on: [pull_request, merge_group]').replaceAll('\n', '\r\n')
  assert.deepEqual([hasPullRequestTrigger(text), hasMergeGroupTrigger(text)], [true, true])
})

test('finds the triggers in a block after an on key with only a comment', () => {
  const text = triggered('on: # triggers\n  pull_request:\n  merge_group:')
  assert.deepEqual([hasPullRequestTrigger(text), hasMergeGroupTrigger(text)], [true, true])
})

test('reads a quoted job key and a flow mapping job', () => {
  const text = workflow(`  "lint":\n    runs-on: x\n  'test':\n    runs-on: x\n  build: {runs-on: x}\n`)
  assert.deepEqual(jobNames(text), ['lint', 'test', 'build'])
})

const SPACES = ' '.repeat(80_000)

const isFast = (read) => {
  const start = performance.now()
  read()
  return performance.now() - start < 1000
}

test('reads a job name with a long run of spaces in linear time', () => {
  assert.ok(isFast(() => jobNames(workflow(`  a:\n    name: x${SPACES}y\n`))))
})

test('reads an on value with a long run of spaces in linear time', () => {
  assert.ok(isFast(() => hasPullRequestTrigger(`on: push${SPACES}x\n`)))
})

test('reads a job name that is a folded block scalar', () => {
  assert.deepEqual(jobNames(workflow('  build:\n    name: >-\n      Build\n    runs-on: x\n')), ['Build'])
})

test('finds the merge_group trigger in a flow sequence that spans lines', () => {
  assert.equal(hasMergeGroupTrigger(triggered('on: [\n    push,\n    merge_group\n  ]')), true)
})

test('reads the job names from the lines of a workflow that the parser rejects', () => {
  assert.deepEqual(jobNames(workflow('  a:\n    name: Lint\n    if: !cancelled()\n')), ['Lint'])
})

test('finds the triggers from the lines of a workflow that the parser rejects', () => {
  const text = triggered('on: [pull_request, merge_group]\nenv:\n  x: !tag y')
  assert.deepEqual([hasPullRequestTrigger(text), hasMergeGroupTrigger(text)], [true, true])
})
