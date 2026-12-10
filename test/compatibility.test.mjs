import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const COMPATIBILITY = 'COMPATIBILITY.md'
const NOT_TESTED = 'Not tested'
const TAG = /\bv(\d+)\.(\d+)\.(\d+)\b/
const SCENARIO_HEADER = '| Scenario |'
const TABLE_ROW = /^\|.*\|$/
const DIVIDER_ROW = /^\|[\s|:-]+\|$/

const fileUrl = (name) => new URL(`../${name}`, import.meta.url)
const readText = (name) => readFileSync(fileUrl(name), 'utf8')
const linksCompatibility = (name) => readText(name).includes(`](${COMPATIBILITY})`)
const versionParts = (text) => text.match(TAG).slice(1).map(Number)
const packageVersion = () => versionParts(`v${JSON.parse(readText('package.json')).version}`)

const notNewer = (tag, limit) => {
  const index = tag.findIndex((part, position) => part !== limit[position])
  return index === -1 || tag[index] < limit[index]
}

const scenarioRows = () => {
  const lines = readText(COMPATIBILITY).split('\n')
  const start = lines.findIndex((line) => line.startsWith(SCENARIO_HEADER))
  const end = lines.findIndex((line, index) => index > start && !TABLE_ROW.test(line))
  return lines.slice(start + 1, end === -1 ? undefined : end).filter((line) => !DIVIDER_ROW.test(line))
}

const namesReleasedTag = (row) => TAG.test(row) && notNewer(versionParts(row), packageVersion())

test('the compatibility results file exists', () => {
  assert.equal(existsSync(fileUrl(COMPATIBILITY)), true)
})

test('the README links the compatibility results', () => {
  assert.equal(linksCompatibility('README.md'), true)
})

test('the release steps link the compatibility results', () => {
  assert.equal(linksCompatibility('RELEASING.md'), true)
})

test('each scenario row names a released tag or says that nobody tested it', () => {
  const rows = scenarioRows()
  const unknown = rows.filter((row) => !row.includes(NOT_TESTED) && !namesReleasedTag(row))
  assert.ok(rows.length > 0)
  assert.deepEqual(unknown, [])
})
