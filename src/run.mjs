import { actionReferences, actionViolations } from './actions.mjs'
import { RULESET_NAME, rulesetBody, settingsRequests } from './settings.mjs'
import { missingFiles, readTemplateFiles } from './template.mjs'

export const USAGE = 'Usage: repo-baseline <owner/repo> [--check <name>]... [--approvals <n>] [--dry-run]'

const BRANCH = 'repo-baseline'
const PR_TITLE = 'ci: add the repo baseline'
const PR_BODY = 'Adds the Conventional Commits check, the Dependabot config for GitHub Actions, and CONTRIBUTING.md from repo-baseline.'
const REPO_NAME = /^[\w.-]+\/[\w.-]+$/
const APPROVALS = /^(\d|10)$/

const usageError = (reason) => new Error(`${reason}\n${USAGE}`)

const requestError = (method, path, { status, message }) =>
  new Error(`${method} ${path} failed with HTTP ${status}${message ? `: ${message}` : ''}`)

const parseApprovals = (value) => {
  if (!APPROVALS.test(value ?? '')) throw usageError('--approvals needs a whole number from 0 to 10.')
  return Number(value)
}

export function parseArgs(argv) {
  const options = { repo: undefined, checks: [], dryRun: false, approvals: 0 }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--check') {
      const name = argv[index + 1]
      if (!name || name.startsWith('--')) throw usageError('--check needs a check name.')
      options.checks.push(name)
      index += 1
    } else if (arg === '--approvals') {
      options.approvals = parseApprovals(argv[index + 1])
      index += 1
    } else if (arg.startsWith('--')) throw usageError(`Unknown option: ${arg}`)
    else if (options.repo) throw usageError('Give only one repo.')
    else options.repo = arg
  }
  if (!REPO_NAME.test(options.repo ?? '')) throw usageError('Give the repo as owner/repo.')
  return options
}

const read = (gh, path) => {
  const result = gh('GET', path)
  if (result.ok) return result.data
  if (result.status === 404) return null
  throw requestError('GET', path, result)
}

const write = (gh, { method, path, body }) => {
  const result = gh(method, path, body)
  if (!result.ok) throw requestError(method, path, result)
  return result.data
}

const repoState = (gh, repo) => {
  const info = read(gh, `repos/${repo}`)
  if (!info) throw new Error(`Cannot find ${repo}. Check the name and your gh login.`)
  const branch = info.default_branch
  const head = branch && read(gh, `repos/${repo}/git/ref/heads/${branch}`)
  if (!head) throw new Error(`${repo} has no commits. Create it with a README first, for example gh repo create --add-readme.`)
  return { branch, headSha: head.object.sha, isPublic: info.visibility === 'public' }
}

const decode = (content) => Buffer.from(content, 'base64').toString('utf8')

const workflowViolations = (gh, repo, branch) => {
  const entries = read(gh, `repos/${repo}/contents/.github/workflows?ref=${branch}`) ?? []
  return entries
    .filter((entry) => /\.ya?ml$/.test(entry.name))
    .flatMap((entry) => actionViolations(actionReferences(decode(read(gh, `repos/${repo}/contents/${entry.path}?ref=${branch}`).content))))
}

const filesToAdd = (gh, repo, branch) => {
  const files = readTemplateFiles()
  const existing = new Set(files.filter((file) => read(gh, `repos/${repo}/contents/${file.path}?ref=${branch}`)).map((file) => file.path))
  return missingFiles(files, existing)
}

const rulesetRequest = (gh, repo, rules) => {
  const existing = (read(gh, `repos/${repo}/rulesets`) ?? []).find((ruleset) => ruleset.name === RULESET_NAME)
  const path = existing ? `repos/${repo}/rulesets/${existing.id}` : `repos/${repo}/rulesets`
  return { method: existing ? 'PUT' : 'POST', path, body: rulesetBody(rules) }
}

const openPullRequest = (gh, repo, { branch, headSha }, files) => {
  const baseTree = read(gh, `repos/${repo}/git/commits/${headSha}`).tree.sha
  const tree = files.map(({ path, content }) => ({ path, mode: '100644', type: 'blob', content }))
  const treeSha = write(gh, { method: 'POST', path: `repos/${repo}/git/trees`, body: { base_tree: baseTree, tree } }).sha
  const commit = write(gh, { method: 'POST', path: `repos/${repo}/git/commits`, body: { message: PR_TITLE, tree: treeSha, parents: [headSha] } })
  write(gh, { method: 'POST', path: `repos/${repo}/git/refs`, body: { ref: `refs/heads/${BRANCH}`, sha: commit.sha } })
  const pull = { title: PR_TITLE, head: BRANCH, base: branch, body: PR_BODY }
  return write(gh, { method: 'POST', path: `repos/${repo}/pulls`, body: pull }).html_url
}

const existingPullRequest = (gh, repo) => {
  if (!read(gh, `repos/${repo}/git/ref/heads/${BRANCH}`)) return { branchExists: false }
  const owner = repo.split('/')[0]
  const [pull] = read(gh, `repos/${repo}/pulls?head=${owner}:${BRANCH}&state=open`) ?? []
  return { branchExists: true, url: pull?.html_url }
}

const addFiles = (gh, repo, state, files, log) => {
  const existing = existingPullRequest(gh, repo)
  if (existing.url) return log(`The baseline PR is already open: ${existing.url}`)
  if (existing.branchExists) return log(`The branch ${BRANCH} exists with no open PR, so the command added no files. Delete the branch ${BRANCH} and run again.`)
  log(`Opened ${openPullRequest(gh, repo, state, files)}`)
}

const applyRequest = (gh, request) => {
  try {
    write(gh, request)
  } catch (error) {
    throw new Error(`${error.message}\nThe command applied only part of the baseline. Run the command again to finish.`)
  }
}

const describe = ({ method, path }) => `${method} ${path}`

const reportPlan = (log, files, requests, violations) => {
  log(files.length ? `Add in a PR: ${files.map((file) => file.path).join(', ')}` : 'The repo has every template file.')
  for (const request of requests) log(describe(request))
  if (violations.length) log(`Action permissions not changed. Pin these to a SHA or replace them: ${violations.join(', ')}`)
}

export function run(argv, { gh, log }) {
  const { repo, checks, approvals, dryRun } = parseArgs(argv)
  const state = repoState(gh, repo)
  const files = filesToAdd(gh, repo, state.branch)
  const violations = workflowViolations(gh, repo, state.branch)
  const requests = [...settingsRequests(repo, { isPublic: state.isPublic, lockActions: !violations.length }), rulesetRequest(gh, repo, { checks, approvals })]
  reportPlan(log, files, requests, violations)
  if (dryRun) return
  if (files.length) addFiles(gh, repo, state, files, log)
  for (const request of requests) applyRequest(gh, request)
  log(`Applied the baseline to ${repo}.`)
}
