import assert from 'node:assert/strict'
import { test } from 'node:test'

import { errorMessage } from '../src/gh.mjs'

test('takes the GitHub message and each validation error from stdout', () => {
  const stdout = JSON.stringify({ message: 'Validation Failed', errors: [{ message: 'Name must be unique' }, 'Bad rule'], status: '422' })
  assert.equal(errorMessage(stdout, 'gh: Validation Failed (HTTP 422)'), 'Validation Failed: Name must be unique, Bad rule')
})

test('falls back to stderr when stdout is not JSON', () => {
  assert.equal(errorMessage('', 'gh: Not Found (HTTP 404)\n'), 'gh: Not Found (HTTP 404)')
})

test('takes the error text when GitHub gives errors as a string', () => {
  const stdout = JSON.stringify({ message: 'Conflict', errors: 'All actions and workflows are allowed on this repository', status: '409' })
  assert.equal(errorMessage(stdout, 'gh: Conflict (HTTP 409)'), 'Conflict: All actions and workflows are allowed on this repository')
})

test('takes only the GitHub message when the body has no errors', () => {
  assert.equal(errorMessage(JSON.stringify({ message: 'Not Found', status: '404' }), 'gh: Not Found (HTTP 404)'), 'Not Found')
})
