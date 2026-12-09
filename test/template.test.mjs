import assert from 'node:assert/strict'
import { test } from 'node:test'

import { actionReferences, actionViolations } from '../src/actions.mjs'
import { TEMPLATE_PATHS, missingFiles, readTemplateFiles } from '../src/template.mjs'

test('reads every template file from this repo', () => {
  const files = readTemplateFiles()
  assert.deepEqual(files.map((file) => file.path), TEMPLATE_PATHS)
  assert.ok(files.every((file) => file.content.length > 0))
})

test('the template workflow uses only pinned GitHub-owned actions', () => {
  const workflow = readTemplateFiles().find((file) => file.path.endsWith('conventional-commits.yml'))
  assert.deepEqual(actionViolations(actionReferences(workflow.content)), [])
})

test('the template Dependabot config gives update PRs a Conventional Commits title', () => {
  const config = readTemplateFiles().find((file) => file.path === '.github/dependabot.yml')
  assert.match(config.content, /package-ecosystem: github-actions/)
  assert.match(config.content, /prefix: ci/)
  assert.match(config.content, /include: scope/)
})

const templateFile = (path) => readTemplateFiles().find((file) => file.path === path)

test('the template Dependabot config puts every action update in one PR', () => {
  assert.match(templateFile('.github/dependabot.yml').content, /groups:\n\s+github-actions:\n\s+patterns:\n\s+- '\*'/)
})

test('keeps only the template files that the target repo does not have', () => {
  const files = [{ path: 'a', content: '1' }, { path: 'b', content: '2' }]
  assert.deepEqual(missingFiles(files, new Set(['a'])), [{ path: 'b', content: '2' }])
})
