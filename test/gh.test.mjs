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

const response = (statusLine, body = '') => `${statusLine}\r\nContent-Type: application/json; charset=utf-8\r\nX-Github-Request-Id: 0000:1111\r\n\r\n${body}`

const spawnResult = (overrides = {}) => ({ status: 0, stdout: response('HTTP/2.0 200 OK'), stderr: '', error: undefined, ...overrides })

const failure = (statusLine, body, stderr) => spawnResult({ status: 1, stdout: response(statusLine, body), stderr })

const CONFLICT_BODY = '{"message":"Conflict","errors":"All actions and workflows are allowed on this repository","documentation_url":"https://docs.github.com/rest/actions/permissions"}'

const recordingSpawn = (result = spawnResult()) => {
  const calls = []
  const spawn = (command, args, options) => {
    calls.push({ command, args, options })
    return result
  }
  return { spawn, calls }
}

test('runs gh api with the method, the path and --include', () => {
  const { spawn, calls } = recordingSpawn()
  ghWith(spawn)('GET', 'repos/octo/app')
  assert.deepEqual([calls[0].command, ...calls[0].args], ['gh', 'api', '--method', 'GET', 'repos/octo/app', '--include'])
})

test('sends no input when the request has no body', () => {
  const { spawn, calls } = recordingSpawn()
  ghWith(spawn)('PUT', 'repos/octo/app/vulnerability-alerts')
  assert.equal(calls[0].options.input, undefined)
})

test('sends the body as JSON on stdin with --input -', () => {
  const { spawn, calls } = recordingSpawn()
  ghWith(spawn)('PATCH', 'repos/octo/app', { has_wiki: false })
  assert.deepEqual(calls[0].args.slice(-3), ['--input', '-', '--include'])
  assert.equal(calls[0].options.input, '{"has_wiki":false}')
})

test('reads up to 64 MiB of gh output', () => {
  const { spawn, calls } = recordingSpawn()
  ghWith(spawn)('GET', 'repos/octo/app')
  assert.ok(calls[0].options.maxBuffer >= 64 * 1024 * 1024)
})

test('parses the JSON body of the response on success', () => {
  const { spawn } = recordingSpawn(spawnResult({ stdout: response('HTTP/2.0 200 OK', '{"id":7}') }))
  assert.deepEqual(ghWith(spawn)('GET', 'repos/octo/app/rulesets/7'), { ok: true, status: 200, data: { id: 7 } })
})

test('gives a 409 with the errors as a string as a failed result when stderr has no HTTP status', () => {
  const stderr = 'gh: All actions and workflows are allowed on this repository (Conflict)\n'
  const { spawn } = recordingSpawn(failure('HTTP/2.0 409 Conflict', CONFLICT_BODY, stderr))
  assert.deepEqual(ghWith(spawn)('GET', 'repos/octo/app/actions/permissions/selected-actions'), {
    ok: false,
    status: 409,
    data: null,
    message: 'Conflict: All actions and workflows are allowed on this repository',
  })
})

test('gives a 404 as a failed result with the GitHub message', () => {
  const body = '{"message":"Not Found","documentation_url":"https://docs.github.com/rest","status":"404"}'
  const { spawn } = recordingSpawn(failure('HTTP/2.0 404 Not Found', body, 'gh: Not Found (HTTP 404)\n'))
  assert.deepEqual(ghWith(spawn)('GET', 'repos/octo/app'), { ok: false, status: 404, data: null, message: 'Not Found' })
})

test('gives the 404 of a branch with no protection as a failed result', () => {
  const body = '{"message":"Branch not protected","documentation_url":"https://docs.github.com/rest","status":"404"}'
  const { spawn } = recordingSpawn(failure('HTTP/2.0 404 Not Found', body, 'gh: Branch not protected (HTTP 404)\n'))
  assert.deepEqual(ghWith(spawn)('GET', 'repos/octo/app/branches/main/protection'), { ok: false, status: 404, data: null, message: 'Branch not protected' })
})

test('gives the status of a success response with no body and null data', () => {
  const { spawn } = recordingSpawn(spawnResult({ stdout: response('HTTP/2.0 204 No Content') }))
  assert.deepEqual(ghWith(spawn)('PUT', 'repos/octo/app/vulnerability-alerts'), { ok: true, status: 204, data: null })
})

test('gives a failed result with the stderr text when the error body is not JSON', () => {
  const { spawn } = recordingSpawn(failure('HTTP/1.1 502 Bad Gateway', '<html>Bad Gateway</html>', 'gh: HTTP 502\n'))
  assert.deepEqual(ghWith(spawn)('GET', 'repos/octo/app'), { ok: false, status: 502, data: null, message: 'gh: HTTP 502' })
})

test('names the request when a success body is not JSON', () => {
  const { spawn } = recordingSpawn(spawnResult({ stdout: response('HTTP/2.0 200 OK', 'not json {') }))
  assert.throws(() => ghWith(spawn)('GET', 'repos/octo/app'), /^Error: GET repos\/octo\/app gave a response that is not JSON\.$/)
})

test('tells the user to install gh when the gh command is missing', () => {
  const { spawn } = recordingSpawn(spawnResult({ status: null, error: Object.assign(new Error('spawnSync gh ENOENT'), { code: 'ENOENT' }) }))
  assert.throws(() => ghWith(spawn)('GET', 'repos/octo/app'), /Install the GitHub CLI/)
})

test('names the request and not the gh install when the gh output is too large', () => {
  const { spawn } = recordingSpawn(spawnResult({ status: null, error: Object.assign(new Error('spawnSync gh ENOBUFS'), { code: 'ENOBUFS' }) }))
  assert.throws(() => ghWith(spawn)('GET', 'repos/octo/app/contents/big.yml'), (error) => error.message.includes('GET repos/octo/app/contents/big.yml') && !error.message.includes('Install the GitHub CLI'))
})

test('shows the gh error text when gh fails with no HTTP response', () => {
  const stderr = 'To get started with GitHub CLI, please run:  gh auth login\n'
  const { spawn } = recordingSpawn(spawnResult({ status: 4, stdout: '', stderr }))
  assert.throws(() => ghWith(spawn)('GET', 'repos/octo/app'), /gh failed on GET repos\/octo\/app: To get started with GitHub CLI, please run: {2}gh auth login$/)
})

test('shows the gh error text when a network error leaves no HTTP response', () => {
  const stderr = 'error connecting to api.github.com\n'
  const { spawn } = recordingSpawn(spawnResult({ status: 1, stdout: '', stderr }))
  assert.throws(() => ghWith(spawn)('GET', 'repos/octo/app'), /^Error: gh failed on GET repos\/octo\/app: error connecting to api\.github\.com$/)
})

test('falls back to stderr when stdout is text that is not JSON', () => {
  assert.equal(errorMessage('not json {', 'gh: Bad Gateway (HTTP 502)\n'), 'gh: Bad Gateway (HTTP 502)')
})

test('gives no headers when a read does not ask for them', () => {
  const { spawn } = recordingSpawn()
  assert.equal('headers' in ghWith(spawn)('GET', 'user'), false)
})

test('gives the response headers with lowercase names and the JSON body when a read asks for the headers', () => {
  const stdout = 'HTTP/2.0 200 OK\r\nX-Oauth-Scopes: repo, workflow\r\nContent-Type: application/json\r\n\r\n{"login":"octocat"}'
  const result = ghWith(recordingSpawn(spawnResult({ stdout })).spawn)('GET', 'user', undefined, { include: true })
  assert.deepEqual([result.headers['x-oauth-scopes'], result.data], ['repo, workflow', { login: 'octocat' }])
})
