import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const ROOT = new URL('../', import.meta.url)
const RUN_HEADING = '## How a run works'
const CHANGES_DOC = 'docs/what-it-changes.md'
const RUN_LINK = '../CONTRIBUTING.md#how-a-run-works'
const MERMAID_BLOCK = /```mermaid\n([\s\S]*?)```/
const NUMBERED_STEP = /^\d+\. /gm
const NAMED_FUNCTION = /`(\w+)\(\)`/g
const SOURCES = ['src/run.mjs', 'src/args.mjs', 'src/pulls.mjs', 'src/report.mjs', 'src/requests.mjs', 'src/rulesets.mjs', 'src/workflows.mjs', 'src/settings.mjs']
const MIN_STEPS = 5

const readText = (path) => readFileSync(new URL(path, ROOT), 'utf8')
const section = (path, heading) => readText(path).split(/^(?=## )/m).find((part) => part.startsWith(`${heading}\n`))
const runSection = () => section('CONTRIBUTING.md', RUN_HEADING) ?? ''
const textAfterDiagram = () => runSection().split(MERMAID_BLOCK).at(-1)
const namedFunctions = () => [...new Set([...runSection().matchAll(NAMED_FUNCTION)].map(([, name]) => name))]
const defines = (name) => SOURCES.some((path) => new RegExp(`(const ${name} =|function ${name}\\()`).test(readText(path)))

test('the contributor guide has a section that shows how a run works', () => {
  assert.ok(section('CONTRIBUTING.md', RUN_HEADING), `missing: ${RUN_HEADING}`)
})

test('the run section has a top-down Mermaid flowchart', () => {
  const [, diagram = ''] = runSection().match(MERMAID_BLOCK) ?? []
  assert.match(diagram, /^flowchart TD\n/)
})

test('the run section gives the steps of the diagram as a numbered list after it', () => {
  const steps = textAfterDiagram().match(NUMBERED_STEP) ?? []
  assert.ok(steps.length >= MIN_STEPS, `found ${steps.length} numbered steps`)
})

test('the run section names functions of the CLI', () => {
  assert.ok(namedFunctions().length > 0)
})

test('each function that the run section names exists in the source', () => {
  assert.deepEqual(namedFunctions().filter((name) => !defines(name)), [])
})

test('the doc about changes links to the run section of the contributor guide before its first section', () => {
  const intro = readText(CHANGES_DOC).split(/^## /m)[0]
  assert.ok(intro.includes(`](${RUN_LINK})`), `no link to ${RUN_LINK}`)
})
