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

const isBaselinePull = (pull, base) => pull.title === PR_TITLE && pull.base?.ref === base

const madeByBaseline = (gh, repo, ref) => read(gh, `repos/${repo}/git/commits/${ref.object.sha}`)?.message === PR_TITLE

const existingPullRequest = (gh, repo, base) => {
  const ref = read(gh, `repos/${repo}/git/ref/heads/${BRANCH}`)
  if (!ref) return NO_BRANCH
  const owner = repo.split('/')[0]
  const pulls = read(gh, `repos/${repo}/pulls?head=${owner}%3A${BRANCH}&state=open`) ?? []
  const url = pulls.find((candidate) => isBaselinePull(candidate, base))?.html_url
  return { branchExists: true, base, url, resumable: !url && madeByBaseline(gh, repo, ref) }
}

export const isStale = (pending) => pending.branchExists && !pending.url && !pending.resumable

export const pendingFor = (gh, repo, branch, files) => (files.length ? existingPullRequest(gh, repo, branch) : NO_BRANCH)

export const pullRequestSteps = (gh, repo, { state, files, pending }, log) => {
  if (!files.length || pending.url || isStale(pending)) return []
  const pull = pullStep(gh, repo, state, files, log)
  return pending.resumable ? [pull] : [...branchSteps(gh, repo, state, files), pull]
}
