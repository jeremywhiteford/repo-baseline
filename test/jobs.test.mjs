import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

import { jobNames } from '../src/jobs.mjs'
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
