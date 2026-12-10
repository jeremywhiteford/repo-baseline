export const TARGET_PREFIX = 'repo-baseline-test-'
export const TOKEN_VARIABLE = 'REPO_BASELINE_INTEGRATION_TOKEN'
export const BASELINE_RULESET = 'baseline'
export const BASELINE_TITLE = 'ci: add the repo baseline'

export const SCENARIO_NAMES = ['fresh', 'protected', 'monorepo', 'rerun', 'partial-failure']

const TARGET_NAME = new RegExp(`^${TARGET_PREFIX}(${SCENARIO_NAMES.join('|')})-(local-[0-9a-f]+|\\d+-\\d+)$`)
const TARGET_FORM = `${TARGET_PREFIX}<scenario>-<run-id>`
const REPO_PARTS = /^([\w.-]+)\/([\w.-]+)$/
const TOKEN_SHAPES = /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g
const REDACTED = '[redacted]'

const refuse = (repo, reason) => new Error(`Refused target ${repo}: ${reason}.`)

const sameName = (left, right) => left?.toLowerCase() === right?.toLowerCase()

export function checkTargetName(repo, owner) {
  const match = REPO_PARTS.exec(repo)
  if (!match) throw refuse(repo, 'give the target as owner/name')
  if (!sameName(match[1], owner)) throw refuse(repo, `the owner must be ${owner}`)
  if (!TARGET_NAME.test(match[2])) throw refuse(repo, `the repo name must match ${TARGET_FORM}`)
}

const identityProblem = (info, repo, owner) => {
  if (!sameName(info.full_name, repo)) return `GitHub resolves to ${info.full_name}`
  if (!sameName(info.owner?.login, owner)) return `GitHub gives the owner ${info.owner?.login}`
  if (!TARGET_NAME.test(info.name)) return `GitHub gives the name ${info.name}`
  if (info.permissions?.admin !== true) return 'the token has no admin access'
  return null
}

export function verifyTarget(gh, repo, owner) {
  checkTargetName(repo, owner)
  const result = gh('GET', `repos/${repo}`)
  if (!result.ok) throw refuse(repo, `the repo does not exist or the token cannot read it (HTTP ${result.status})`)
  const problem = identityProblem(result.data, repo, owner)
  if (problem) throw refuse(repo, problem)
  return result.data
}

export function requireToken(env) {
  const token = env[TOKEN_VARIABLE]
  if (!token) throw new Error(`${TOKEN_VARIABLE} is not set. Set it to a GitHub token of the owner of the repo-baseline-test-* repos, then run again.`)
  return token
}

const replaceAll = (text, secret) => (secret ? text.split(secret).join(REDACTED) : text)

export function redact(text, secrets = []) {
  return secrets.reduce(replaceAll, String(text)).replace(TOKEN_SHAPES, REDACTED)
}

export function requestEntry(args) {
  const methodAt = args.indexOf('--method')
  return { method: args[methodAt + 1], path: redact(args[methodAt + 2]) }
}

const isWrite = ({ method }) => method !== 'GET'

const inTarget = (path, repo) => path === `repos/${repo}` || path.startsWith(`repos/${repo}/`)

const isExpected = ({ method, path }, repo) => method !== 'DELETE' && inTarget(path, repo)

export function unexpectedWrites(requests, repo) {
  return requests.filter(isWrite).filter((request) => !isExpected(request, repo)).map(({ method, path }) => `${method} ${path}`)
}

const countOf = (items, matches) => items.filter(matches).length

export function duplicateArtifacts({ rulesets, pulls }) {
  const rulesetCount = countOf(rulesets, (ruleset) => ruleset.name === BASELINE_RULESET)
  const pullCount = countOf(pulls, (pull) => pull.title === BASELINE_TITLE)
  return [rulesetCount > 1 ? `${rulesetCount} rulesets named ${BASELINE_RULESET}` : null, pullCount > 1 ? `${pullCount} baseline PRs` : null].filter(Boolean)
}

export function summaryLine({ revision, scenario, outcome, reason }, secrets) {
  const entry = { revision, scenario, outcome, ...(reason ? { reason: redact(reason, secrets) } : {}) }
  return JSON.stringify(entry)
}
