import { spawnSync } from 'node:child_process'

const HTTP_STATUS = /HTTP (\d{3})/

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

export function gh(method, path, body) {
  const args = ['api', '--method', method, path, ...(body ? ['--input', '-'] : [])]
  const result = spawnSync('gh', args, { input: body ? JSON.stringify(body) : undefined, encoding: 'utf8' })
  if (result.error) throw new Error(`Cannot run gh: ${result.error.message}. Install the GitHub CLI and run gh auth login.`)
  if (result.status === 0) return { ok: true, status: 200, data: parse(result.stdout) }
  const status = Number(HTTP_STATUS.exec(result.stderr)?.[1] ?? 0)
  return { ok: false, status, data: null, message: errorMessage(result.stdout, result.stderr) }
}
