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
