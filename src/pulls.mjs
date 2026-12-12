import { NOT_FOUND, read, requestError, write } from './requests.mjs'

export const BRANCH = 'repo-baseline'
const NO_BRANCH = { branchExists: false }
const PR_TITLE = 'ci: add the repo baseline'
const FORMATTER_NOTE = 'The files use the Prettier defaults. If a format check fails, run the formatter of the repo on this branch and push the result.'
const WORKFLOW_SCOPE = 'GitHub refused the baseline files. Adding a file under .github/workflows needs the workflow scope. Run gh auth refresh -s workflow, then run again.'

const writeTree = (gh, repo, body) => {
  const path = `repos/${repo}/git/trees`
  const result = gh('POST', path, body)
  if (result.ok) return result.data
  if (result.status === NOT_FOUND) throw new Error(WORKFLOW_SCOPE)
  throw requestError('POST', path, result)
}

export const openPullRequest = (gh, repo, { branch, headSha }, files) => {
  const baseTree = read(gh, `repos/${repo}/git/commits/${headSha}`).tree.sha
  const tree = files.map(({ path, content }) => ({ path, mode: '100644', type: 'blob', content }))
  const treeSha = writeTree(gh, repo, { base_tree: baseTree, tree }).sha
  const commit = write(gh, { method: 'POST', path: `repos/${repo}/git/commits`, body: { message: PR_TITLE, tree: treeSha, parents: [headSha] } })
  write(gh, { method: 'POST', path: `repos/${repo}/git/refs`, body: { ref: `refs/heads/${BRANCH}`, sha: commit.sha } })
  const body = `Adds these files from repo-baseline: ${files.map((file) => file.path).join(', ')}.\n\n${FORMATTER_NOTE}`
  const pull = { title: PR_TITLE, head: BRANCH, base: branch, body }
  return write(gh, { method: 'POST', path: `repos/${repo}/pulls`, body: pull }).html_url
}

const isBaselinePull = (pull, base) => pull.title === PR_TITLE && pull.base?.ref === base

const existingPullRequest = (gh, repo, base) => {
  if (!read(gh, `repos/${repo}/git/ref/heads/${BRANCH}`)) return { branchExists: false }
  const owner = repo.split('/')[0]
  const pulls = read(gh, `repos/${repo}/pulls?head=${owner}%3A${BRANCH}&state=open`) ?? []
  const pull = pulls.find((candidate) => isBaselinePull(candidate, base))
  return { branchExists: true, base, url: pull?.html_url }
}

export const isStale = (pending) => pending.branchExists && !pending.url

export const pendingFor = (gh, repo, branch, files) => (files.length ? existingPullRequest(gh, repo, branch) : NO_BRANCH)
