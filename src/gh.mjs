import { spawnSync } from 'node:child_process'

const HTTP_STATUS = /HTTP (\d{3})/
const MAX_OUTPUT_MIB = 64
const MAX_OUTPUT_BYTES = MAX_OUTPUT_MIB * 1024 * 1024
const OUTPUT_TOO_LARGE = 'ENOBUFS'

const parse = (stdout) => (stdout.trim() ? JSON.parse(stdout) : null)

const parseOrNull = (stdout) => {
  try {
    return parse(stdout)
  } catch {
    return null
  }
}

const errorText = (error) => (typeof error === 'string' ? error : error?.message)

const errorList = (errors) => (Array.isArray(errors) ? errors : [errors])

export function errorMessage(stdout, stderr) {
  const body = parseOrNull(stdout)
  if (!body?.message) return stderr.trim()
  const details = errorList(body.errors).map(errorText).filter(Boolean)
  return details.length ? `${body.message}: ${details.join(', ')}` : body.message
}

const spawnError = (method, path, error) =>
  error.code === OUTPUT_TOO_LARGE
    ? new Error(`${method} ${path} gave more than ${MAX_OUTPUT_MIB} MiB of output.`)
    : new Error(`Cannot run gh: ${error.message}. Install the GitHub CLI and run gh auth login.`)

const HEAD_END = /\r?\n\r?\n/
const HEADER = /^([^:\s]+):\s*(.*)$/

const headerEntries = (head) =>
  head
    .split(/\r?\n/)
    .slice(1)
    .map((line) => HEADER.exec(line))
    .filter(Boolean)
    .map(([, name, value]) => [name.toLowerCase(), value.trim()])

const withHeaders = (stdout) => {
  const end = HEAD_END.exec(stdout)
  const head = end ? stdout.slice(0, end.index) : stdout
  const body = end ? stdout.slice(end.index + end[0].length) : ''
  return { ok: true, status: 200, data: parse(body), headers: Object.fromEntries(headerEntries(head)) }
}

export const ghWith = (spawn) => (method, path, body, { include = false } = {}) => {
  const args = ['api', '--method', method, path, ...(body ? ['--input', '-'] : []), ...(include ? ['--include'] : [])]
  const result = spawn('gh', args, { input: body ? JSON.stringify(body) : undefined, encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES })
  if (result.error) throw spawnError(method, path, result.error)
  if (result.status === 0 && include) return withHeaders(result.stdout)
  if (result.status === 0) return { ok: true, status: 200, data: parse(result.stdout) }
  const status = HTTP_STATUS.exec(result.stderr)?.[1]
  if (!status) throw new Error(`gh failed on ${method} ${path}: ${result.stderr.trim() || `exit status ${result.status}`}`)
  return { ok: false, status: Number(status), data: null, message: errorMessage(result.stdout, result.stderr) }
}

export const gh = ghWith(spawnSync)
