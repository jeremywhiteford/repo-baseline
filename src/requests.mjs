const EMPTY_REPO = 409
export const FORBIDDEN = 403
export const NOT_FOUND = 404
export const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/')

export const contentsPath = (repo, path, branch) => `repos/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`

export const requestError = (method, path, { status, message }) =>
  new Error(`${method} ${path} failed with HTTP ${status}${message ? `: ${message}` : ''}`)

export const read = (gh, path) => {
  const result = gh('GET', path)
  if (result.ok) return result.data
  if (result.status === 404) return null
  throw requestError('GET', path, result)
}

export const write = (gh, { method, path, body }) => {
  const result = gh(method, path, body)
  if (!result.ok) throw requestError(method, path, result)
  return result.data
}

const requireAdmin = (gh, repo, info) => {
  if (info.permissions?.admin === true) return
  const login = read(gh, 'user')?.login ?? 'in use'
  throw new Error(`The gh account ${login} has no admin access to ${repo}. Log in to gh with an account that has admin access, then run again.`)
}

const readHead = (gh, repo, branch) => {
  const path = `repos/${repo}/git/ref/heads/${encodePath(branch)}`
  const result = gh('GET', path)
  if (result.ok) return result.data
  if (result.status === NOT_FOUND || result.status === EMPTY_REPO) return null
  throw requestError('GET', path, result)
}

export const repoState = (gh, repo) => {
  const info = read(gh, `repos/${repo}`)
  if (!info) throw new Error(`Cannot find ${repo}. Check the name and your gh login.`)
  requireAdmin(gh, repo, info)
  const branch = info.default_branch
  const head = branch && readHead(gh, repo, branch)
  if (!head) throw new Error(`${repo} has no commits. Create it with a README first, for example gh repo create --add-readme.`)
  return { branch, headSha: head.object.sha, isPublic: info.visibility === 'public', current: info }
}

export const decode = (content) => Buffer.from(content, 'base64').toString('utf8')

export const readFile = ({ gh, repo, branch }, path) => {
  const file = read(gh, contentsPath(repo, path, branch))
  return file && { ...file, path }
}

export const readText = (context, path) => {
  const file = readFile(context, path)
  return file ? decode(file.content) : null
}

const stepName = ({ method, path, body }, repo) =>
  path === `repos/${repo}` && body ? `${method} ${path} (${Object.keys(body).join(', ')})` : `${method} ${path}`

const stepList = (names) => names.join(', ') || 'none'

const partialError = (error, names, index) => {
  const steps = `Applied: ${stepList(names.slice(0, index))}.\nNot applied: ${stepList(names.slice(index))}.`
  return new Error(`${error.message}\nThe command applied only part of the baseline.\n${steps}\nRun the command again to finish.`)
}

const applySteps = (steps) =>
  steps.reduce((previous, step, index) => {
    try {
      return step.run(previous)
    } catch (error) {
      throw partialError(error, steps.map(({ name }) => name), index)
    }
  }, undefined)

export const applyRequests = (gh, requests, repo, firstSteps = []) =>
  applySteps([...firstSteps, ...requests.map((request) => ({ name: stepName(request, repo), run: () => write(gh, request) }))])

export const readOptional = (gh, path) => {
  const result = gh('GET', path)
  return result.ok ? result.data : null
}

export const readEnabled = (gh, path) => ({ enabled: gh('GET', path).ok })
