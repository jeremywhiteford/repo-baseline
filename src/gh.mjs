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

export const ghWith = (spawn) => (method, path, body) => {
  const args = ['api', '--method', method, path, ...(body ? ['--input', '-'] : [])]
  const result = spawn('gh', args, { input: body ? JSON.stringify(body) : undefined, encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES })
  if (result.error) throw spawnError(method, path, result.error)
  if (result.status === 0) return { ok: true, status: 200, data: parse(result.stdout) }
  const status = HTTP_STATUS.exec(result.stderr)?.[1]
  if (!status) throw new Error(`gh failed on ${method} ${path}: ${result.stderr.trim() || `exit status ${result.status}`}`)
  return { ok: false, status: Number(status), data: null, message: errorMessage(result.stdout, result.stderr) }
}

export const gh = ghWith(spawnSync)
