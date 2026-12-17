import { isActionsLock } from './settings.mjs'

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

const ghLogin = (gh) => {
  const result = gh('GET', 'user')
  return result.ok ? result.data?.login : undefined
}

const notFoundError = (gh, repo) => {
  const login = ghLogin(gh)
  if (!login) return new Error(`Cannot find ${repo}. Check the name and your gh login.`)
  return new Error(`Cannot find ${repo} as the gh account ${login}. Check the name, or log in to gh with an account that can see the repo.`)
}

const requireAdmin = (gh, repo, info) => {
  if (info.permissions?.admin === true) return
  const login = ghLogin(gh) ?? 'in use'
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
  if (!info) throw notFoundError(gh, repo)
  requireAdmin(gh, repo, info)
  const branch = info.default_branch
  const head = branch && readHead(gh, repo, branch)
  if (!head) throw new Error(`${repo} has no commits. Create it with a README first, for example gh repo create --add-readme.`)
  return { branch, headSha: head.object.sha, isPublic: info.visibility === 'public', archived: info.archived === true, current: info }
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

const ACTIONS_POLICY = 409
const SKIPPED = Symbol('skipped')
const ACTIONS_POLICY_NOTE =
  'GitHub refused a change to the Actions permissions with HTTP 409, because an organization or enterprise policy controls the Actions permissions of this repo. The command skipped the action lock and sent the other writes. Change the policy in the organization or enterprise settings to lock the actions.'

const stepName = ({ method, path, body }, repo) =>
  path === `repos/${repo}` && body ? `${method} ${path} (${Object.keys(body).join(', ')})` : `${method} ${path}`

const stepList = (names) => names.join(', ') || 'none'

const partialError = (error, applied, remaining) => {
  const steps = `Applied: ${stepList(applied)}.\nNot applied: ${stepList(remaining)}.`
  return new Error(`${error.message}\nThe command applied only part of the baseline.\n${steps}\nRun the command again to finish.`)
}

const runStep = ({ previous, applied, skipped }, step) => {
  const result = step.run(previous)
  if (result === SKIPPED) return { previous: result, applied, skipped: skipped + 1 }
  return { previous: result, applied: [...applied, step.name], skipped }
}

const applySteps = (steps) =>
  steps.reduce((state, step, index) => {
    try {
      return runStep(state, step)
    } catch (error) {
      throw partialError(error, state.applied, steps.slice(index).map(({ name }) => name))
    }
  }, { previous: undefined, applied: [], skipped: 0 })

const writeLock = (gh, request, log) => (previous) => {
  if (previous === SKIPPED) return SKIPPED
  const result = gh(request.method, request.path, request.body)
  if (result.ok) return result.data
  if (result.status !== ACTIONS_POLICY) throw requestError(request.method, request.path, result)
  log(ACTIONS_POLICY_NOTE)
  return SKIPPED
}

const requestStep = (gh, request, { repo, log }) => ({
  name: stepName(request, repo),
  run: isActionsLock(request, repo) ? writeLock(gh, request, log) : () => write(gh, request),
})

export const applyRequests = (gh, requests, { repo, log, firstSteps = [] }) =>
  applySteps([...firstSteps, ...requests.map((request) => requestStep(gh, request, { repo, log }))])

export const readOptional = (gh, path) => {
  const result = gh('GET', path)
  return result.ok ? result.data : null
}

export const readEnabled = (gh, path) => ({ enabled: gh('GET', path).ok })
