import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import { TEMPLATE_PATHS, templateSource } from '../src/template.mjs'

const ROOT = new URL('../', import.meta.url)
const AGENTS_GUIDE = 'AGENTS.md'
const TEST_LINK = /Test: \[([^\]]+)\]\((test\/[\w.-]+\.test\.mjs)\)/g

const readText = (path) => readFileSync(new URL(path, ROOT), 'utf8')
const testLinks = () => [...readText(AGENTS_GUIDE).matchAll(TEST_LINK)].map(([, name, file]) => ({ name, file }))
const definesTest = ({ name, file }) => existsSync(new URL(file, ROOT)) && readText(file).includes(`test('${name}'`)

test('this repo has a root guide for agents that maintain the CLI', () => {
  assert.ok(existsSync(new URL(AGENTS_GUIDE, ROOT)))
})

test('the command does not add the agents guide to a target repo', () => {
  assert.equal(TEMPLATE_PATHS.includes(AGENTS_GUIDE), false)
  assert.equal(TEMPLATE_PATHS.map(templateSource).includes(AGENTS_GUIDE), false)
})

test('each guarantee in the agents guide links to a test', () => {
  assert.ok(testLinks().length > 0)
})

test('each test that the agents guide links to exists with that name', () => {
  assert.deepEqual(testLinks().filter((link) => !definesTest(link)), [])
})
