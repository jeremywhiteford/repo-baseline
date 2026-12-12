import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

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
