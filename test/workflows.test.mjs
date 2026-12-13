import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import { TEMPLATE_SOURCES } from '../src/template.mjs'
import { parseYaml } from '../src/yaml.mjs'

const WORKFLOWS = new URL('../.github/workflows/', import.meta.url)

const workflow = (name) => parseYaml(readFileSync(new URL(name, WORKFLOWS), 'utf8'))
const workflowNames = () => readdirSync(WORKFLOWS).filter((name) => name.endsWith('.yml'))
const jobsOf = (name) => [...workflow(name).get('jobs')].map(([key, job]) => ({ name: `${name} ${key}`, job }))

test('each workflow job stops at a timeout', () => {
  const jobs = workflowNames().flatMap(jobsOf)
  assert.deepEqual(jobs.filter(({ job }) => !Number(job.get('timeout-minutes'))).map(({ name }) => name), [])
})

test('a new push to a PR cancels the older test run of that PR', () => {
  const concurrency = workflow('tests.yml').get('concurrency')
  assert.deepEqual([...concurrency], [
    ['group', 'tests-${{ github.event.pull_request.number || github.ref }}'],
    ['cancel-in-progress', "${{ github.event_name == 'pull_request' }}"],
  ])
})

test('the integration job reads its token only after the integration environment allows it', () => {
  assert.equal(workflow('integration.yml').get('jobs').get('scenarios').get('environment'), 'integration')
})

const PINNED_PRETTIER = /prettier@(\d+\.\d+\.\d+) --no-config --check/

const isPrettierStep = (step) => PINNED_PRETTIER.test(step.get('run') ?? '')
const testJobs = () => [...workflow('tests.yml').get('jobs')]
const prettierSteps = () => testJobs().flatMap(([, job]) => job.get('steps') ?? []).filter(isPrettierStep)

const contributingCommand = () => readFileSync(new URL('../CONTRIBUTING.md', import.meta.url), 'utf8').split('\n').find((line) => line.includes('prettier'))

test('the tests workflow checks the template files with a pinned Prettier version', () => {
  assert.equal(prettierSteps().length, 1)
})

test('the tests workflow checks the source of each template file with Prettier', () => {
  assert.match(prettierSteps()[0]?.get('run') ?? '', /TEMPLATE_SOURCES/)
})

test('the tests job waits for the Prettier check', () => {
  const [key] = testJobs().find(([, job]) => (job.get('steps') ?? []).some(isPrettierStep)) ?? []
  assert.ok(workflow('tests.yml').get('jobs').get('tests').get('needs').includes(key))
})

test('the contributor guide uses the Prettier version of the tests workflow', () => {
  const [, version] = PINNED_PRETTIER.exec(prettierSteps()[0]?.get('run') ?? '') ?? []
  assert.ok(contributingCommand().includes(`prettier@${version} `), contributingCommand())
})

test('the contributor guide checks the source of each template file with Prettier', () => {
  assert.deepEqual(Object.values(TEMPLATE_SOURCES).filter((path) => !contributingCommand().split(' ').includes(path)), [])
})
