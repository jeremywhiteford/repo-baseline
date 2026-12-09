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
