import { createHash } from 'node:crypto'

import { NOT_FOUND, encodePath, read, requestError, write } from './requests.mjs'

export const BRANCH = 'repo-baseline'
const NO_BRANCH = { branchExists: false }
const PR_TITLE = 'ci: add the repo baseline'
const FORMATTER_NOTE = 'The files use the Prettier defaults. If a format check fails, run the formatter of the repo on this branch and push the result.'
const WORKFLOW_SCOPE = 'GitHub refused the baseline files. Adding a file under .github/workflows needs the workflow scope. Run gh auth refresh -s workflow, then run again.'

const WORKFLOW_FOLDER = '.github/workflows/'
const SCOPES_HEADER = 'x-oauth-scopes'
const WORKFLOW_SCOPE_NAME = 'workflow'
const NO_CHANGE_MADE = 'The command made no change.'
const SCOPE_PROBLEM = 'The gh token has no workflow scope, and the baseline PR adds files under .github/workflows. GitHub refuses these files without the scope.'
const SCOPE_FIX = 'Run gh auth refresh -s workflow, then run again.'
export const SCOPE_WARNING = `${SCOPE_PROBLEM} ${SCOPE_FIX}`
export const SCOPE_STOP = `${SCOPE_PROBLEM} ${NO_CHANGE_MADE} ${SCOPE_FIX}`

const writeTree = (gh, repo, body) => {
  const path = `repos/${repo}/git/trees`
  const result = gh('POST', path, body)
  if (result.ok) return result.data
  if (result.status === NOT_FOUND) throw new Error(WORKFLOW_SCOPE)
  throw requestError('POST', path, result)
}

const pullBody = (files) => `Adds these files from repo-baseline: ${files.map((file) => file.path).join(', ')}.\n\n${FORMATTER_NOTE}`

const treeEntries = (files) => files.map(({ path, content }) => ({ path, mode: '100644', type: 'blob', content }))

const branchSteps = (gh, repo, { headSha }, files) => [
  {
    name: `POST repos/${repo}/git/trees`,
    run: () => writeTree(gh, repo, { base_tree: read(gh, `repos/${repo}/git/commits/${headSha}`).tree.sha, tree: treeEntries(files) }).sha,
  },
  { name: `POST repos/${repo}/git/commits`, run: (tree) => write(gh, { method: 'POST', path: `repos/${repo}/git/commits`, body: { message: PR_TITLE, tree, parents: [headSha] } }).sha },
  { name: `POST repos/${repo}/git/refs`, run: (sha) => write(gh, { method: 'POST', path: `repos/${repo}/git/refs`, body: { ref: `refs/heads/${BRANCH}`, sha } }) },
]

const pullStep = (gh, repo, { branch }, files, log) => ({
  name: `POST repos/${repo}/pulls`,
  run: () => {
    const pull = { title: PR_TITLE, head: BRANCH, base: branch, body: pullBody(files) }
    log(`Opened ${write(gh, { method: 'POST', path: `repos/${repo}/pulls`, body: pull }).html_url}`)
  },
})

const retitledStop = ({ html_url, title }, base) =>
  new Error(`The open PR ${html_url} from the branch ${BRANCH} to ${base} has the title "${title}", not "${PR_TITLE}". The command made no change. Change the PR title back to "${PR_TITLE}", or close the PR, then run again.`)

const findBaselinePull = (pulls, base) => {
  const pull = pulls.find((candidate) => candidate.base?.ref === base)
  if (pull && pull.title !== PR_TITLE) throw retitledStop(pull, base)
  return pull
}

const blobSha = (content) => createHash('sha1').update(`blob ${Buffer.byteLength(content)}\0`).update(content).digest('hex')

const addsFile = (changed, { path, content }) =>
  changed.some(({ filename, status, sha }) => filename === path && status === 'added' && sha === blobSha(content))

const addsOnly = (changed, files) => changed.length === files.length && files.every((file) => addsFile(changed, file))

const madeByBaseline = (gh, repo, base, files) => {
  const compared = read(gh, `repos/${repo}/compare/${encodePath(base)}...${BRANCH}`)
  return compared?.ahead_by === 1 && compared.commits?.[0]?.commit?.message === PR_TITLE && addsOnly(compared.files ?? [], files)
}

const existingPullRequest = (gh, repo, base, files) => {
  if (!read(gh, `repos/${repo}/git/ref/heads/${BRANCH}`)) return NO_BRANCH
  const owner = repo.split('/')[0]
  const pulls = read(gh, `repos/${repo}/pulls?head=${owner}%3A${BRANCH}&state=open`) ?? []
  const url = findBaselinePull(pulls, base)?.html_url
  return { branchExists: true, base, url, resumable: !url && madeByBaseline(gh, repo, base, files) }
}

export const isStale = (pending) => pending.branchExists && !pending.url && !pending.resumable

const writesFiles = (pending) => !pending.url && !isStale(pending) && !pending.resumable

const addsWorkflow = (files) => files.some((file) => file.path.startsWith(WORKFLOW_FOLDER))

const hasWorkflowScope = (gh) => {
  const result = gh('GET', 'user', undefined, { include: true })
  if (!result.ok) throw requestError('GET', 'user', result)
  const scopes = result.headers?.[SCOPES_HEADER]
  if (scopes === undefined) return true
  return scopes.split(',').map((scope) => scope.trim()).includes(WORKFLOW_SCOPE_NAME)
}

export const lacksWorkflowScope = (gh, { files, pending }) => writesFiles(pending) && addsWorkflow(files) && !hasWorkflowScope(gh)

export const pendingFor = (gh, repo, branch, files) => (files.length ? existingPullRequest(gh, repo, branch, files) : NO_BRANCH)

export const pullRequestSteps = (gh, repo, { state, files, pending }, log) => {
  if (!files.length || pending.url || isStale(pending)) return []
  const pull = pullStep(gh, repo, state, files, log)
  return pending.resumable ? [pull] : [...branchSteps(gh, repo, state, files), pull]
}
