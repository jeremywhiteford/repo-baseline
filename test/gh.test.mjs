import assert from 'node:assert/strict'
import { test } from 'node:test'

import { errorMessage, ghWith } from '../src/gh.mjs'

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

const spawnResult = (overrides = {}) => ({ status: 0, stdout: '', stderr: '', error: undefined, ...overrides })

const recordingSpawn = (result = spawnResult()) => {
  const calls = []
  const spawn = (command, args, options) => {
    calls.push({ command, args, options })
    return result
  }
  return { spawn, calls }
}

test('runs gh api with the method and the path', () => {
  const { spawn, calls } = recordingSpawn()
  ghWith(spawn)('GET', 'repos/octo/app')
  assert.deepEqual([calls[0].command, ...calls[0].args], ['gh', 'api', '--method', 'GET', 'repos/octo/app'])
})

test('sends no input when the request has no body', () => {
  const { spawn, calls } = recordingSpawn()
  ghWith(spawn)('PUT', 'repos/octo/app/vulnerability-alerts')
  assert.equal(calls[0].options.input, undefined)
})

test('sends the body as JSON on stdin with --input -', () => {
  const { spawn, calls } = recordingSpawn()
  ghWith(spawn)('PATCH', 'repos/octo/app', { has_wiki: false })
  assert.deepEqual(calls[0].args.slice(-2), ['--input', '-'])
  assert.equal(calls[0].options.input, '{"has_wiki":false}')
})

test('reads up to 64 MiB of gh output', () => {
  const { spawn, calls } = recordingSpawn()
  ghWith(spawn)('GET', 'repos/octo/app')
  assert.ok(calls[0].options.maxBuffer >= 64 * 1024 * 1024)
})

test('parses the JSON that gh prints on success', () => {
  const { spawn } = recordingSpawn(spawnResult({ stdout: '{"id":7}\n' }))
  assert.deepEqual(ghWith(spawn)('GET', 'repos/octo/app/rulesets/7'), { ok: true, status: 200, data: { id: 7 } })
})

test('takes the HTTP status of a failed request from stderr', () => {
  const { spawn } = recordingSpawn(spawnResult({ status: 1, stderr: 'gh: Not Found (HTTP 404)\n' }))
  assert.deepEqual(ghWith(spawn)('GET', 'repos/octo/app'), { ok: false, status: 404, data: null, message: 'gh: Not Found (HTTP 404)' })
})

test('tells the user to install gh when the gh command is missing', () => {
  const { spawn } = recordingSpawn(spawnResult({ status: null, error: Object.assign(new Error('spawnSync gh ENOENT'), { code: 'ENOENT' }) }))
  assert.throws(() => ghWith(spawn)('GET', 'repos/octo/app'), /Install the GitHub CLI/)
})

test('names the request and not the gh install when the gh output is too large', () => {
  const { spawn } = recordingSpawn(spawnResult({ status: null, error: Object.assign(new Error('spawnSync gh ENOBUFS'), { code: 'ENOBUFS' }) }))
  assert.throws(() => ghWith(spawn)('GET', 'repos/octo/app/contents/big.yml'), (error) => error.message.includes('GET repos/octo/app/contents/big.yml') && !error.message.includes('Install the GitHub CLI'))
})

test('shows the gh error text when gh fails with no HTTP status', () => {
  const stderr = 'To get started with GitHub CLI, please run:  gh auth login\n'
  const { spawn } = recordingSpawn(spawnResult({ status: 4, stderr }))
  assert.throws(() => ghWith(spawn)('GET', 'repos/octo/app'), /gh failed on GET repos\/octo\/app: To get started with GitHub CLI, please run: {2}gh auth login$/)
})

test('keeps a 404 as a failed result with the status 404', () => {
  const { spawn } = recordingSpawn(spawnResult({ status: 1, stdout: '{"message":"Not Found"}', stderr: 'gh: Not Found (HTTP 404)\n' }))
  assert.equal(ghWith(spawn)('GET', 'repos/octo/app').status, 404)
})

test('falls back to stderr when stdout is text that is not JSON', () => {
  assert.equal(errorMessage('not json {', 'gh: Bad Gateway (HTTP 502)\n'), 'gh: Bad Gateway (HTTP 502)')
})

test('adds --include when a read asks for the response headers', () => {
  const { spawn, calls } = recordingSpawn()
  ghWith(spawn)('GET', 'user', undefined, { include: true })
  assert.deepEqual(calls[0].args, ['api', '--method', 'GET', 'user', '--include'])
})

test('gives the response headers with lowercase names and the JSON body when a read asks for the headers', () => {
  const stdout = 'HTTP/2.0 200 OK\r\nX-Oauth-Scopes: repo, workflow\r\nContent-Type: application/json\r\n\r\n{"login":"octocat"}'
  const result = ghWith(recordingSpawn(spawnResult({ stdout })).spawn)('GET', 'user', undefined, { include: true })
  assert.deepEqual([result.headers['x-oauth-scopes'], result.data], ['repo, workflow', { login: 'octocat' }])
})
