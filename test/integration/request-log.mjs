import { readFileSync } from 'node:fs'

import { redact } from './guard.mjs'

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
const NOT_FOUND = 'ENOENT'
const NEWLINE = '\n'

const failure = (message) => new Error(redact(message))

const readText = (log, invocation) => {
  try {
    return readFileSync(log, 'utf8')
  } catch (error) {
    if (error.code === NOT_FOUND) return null
    throw failure(`Cannot read the request log of ${invocation} at ${log}: ${error.code ?? error.message}`)
  }
}

const isRecord = (entry) => typeof entry === 'object' && entry !== null && METHODS.has(entry.method) && typeof entry.path === 'string' && entry.path !== ''

const locationOf = ({ log, invocation }, number) => `the request log of ${invocation}, line ${number} of ${log}`

const parseJson = (line, where) => {
  try {
    return JSON.parse(line)
  } catch {
    throw failure(`The record at ${where} is not valid JSON`)
  }
}

const parseLine = (line, where) => {
  const entry = parseJson(line, where)
  if (!isRecord(entry)) throw failure(`The record at ${where} is not a request record with a method and a path`)
  return entry
}

const parseLog = (text, run) => {
  const rows = text.split(NEWLINE)
  const complete = rows.slice(0, -1)
  if (rows.at(-1) !== '') throw failure(`The record at ${locationOf(run, rows.length)} is truncated`)
  return complete.map((line, index) => parseLine(line, locationOf(run, index + 1)))
}

const noLog = ({ log, invocation, status, stderr }, state) => {
  if (status !== 0) return failure(`${invocation} exited with status ${status} before it wrote a request log: ${stderr.trim()}`)
  return failure(`The request log of ${invocation} is ${state} at ${log}`)
}

const expectRead = (requests, { repo, invocation }) => {
  const read = `GET repos/${repo}`
  if (requests.some(({ method }) => method !== 'GET')) return
  if (requests.some(({ method, path }) => `${method} ${path}` === read)) return
  throw failure(`The request log of ${invocation} has no write and no ${read}, so it does not prove a run with no writes`)
}

export function readRequestLog(run) {
  const text = readText(run.log, run.invocation)
  if (text === null) throw noLog(run, 'missing')
  if (text === '') throw noLog(run, 'empty')
  const requests = parseLog(text, run)
  expectRead(requests, run)
  return requests
}
