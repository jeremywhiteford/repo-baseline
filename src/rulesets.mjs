import { FORBIDDEN, NOT_FOUND, encodePath, read, requestError } from './requests.mjs'
import { DEFAULT_ENFORCEMENT, GITHUB_ACTIONS_APP_ID, MANAGED_RULE_TYPES, RULESET_NAME, TITLE_CHECK, rulesetBody, uniqueChecks } from './settings.mjs'

const ORGANIZATION = 'Organization'
const PLAN_LIMIT = 'Upgrade to GitHub Pro or make this repository public'
const isPlanLimit = ({ status, message }) => status === FORBIDDEN && (message ?? '').startsWith(PLAN_LIMIT)

const DEFAULT_PAGE_SIZE = 30

const withLaterPages = (gh, path, rulesets, page = 2) =>
  rulesets.length < DEFAULT_PAGE_SIZE ? rulesets : [...rulesets, ...withLaterPages(gh, path, read(gh, `${path}?page=${page}`) ?? [], page + 1)]

const REPOSITORY = 'Repository'

const needsTarget = (ruleset) => ruleset.name === RULESET_NAME && ruleset.source_type === REPOSITORY && ruleset.target === undefined

const withTarget = (gh, repo) => (ruleset) => (needsTarget(ruleset) ? { ...ruleset, target: read(gh, `repos/${repo}/rulesets/${ruleset.id}`)?.target } : ruleset)

export const readRulesets = (gh, repo, isPublic) => {
  const path = `repos/${repo}/rulesets`
  const result = gh('GET', path)
  if (result.ok) return withLaterPages(gh, path, result.data ?? []).map(withTarget(gh, repo))
  if (isPlanLimit(result) && !isPublic) return null
  if (result.status === NOT_FOUND) return []
  throw requestError('GET', path, result)
}

const ALL_BRANCHES = ['~DEFAULT_BRANCH', '~ALL']

const CHARACTER_CLASS = /[[\]]/

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const globExpression = (pattern) => {
  let expression = ''
  for (let index = 0; index < pattern.length; index += 1) {
    if ((index === 0 || pattern[index - 1] === '/') && pattern.startsWith('**/', index)) {
      expression += '(?:[^/]+/)*'
      index += 2
    } else if (pattern[index] === '*') expression += '[^/]*'
    else if (pattern[index] === '?') expression += '[^/]'
    else expression += escapeRegExp(pattern[index])
  }
  return new RegExp(`^${expression}$`)
}

const matchesPattern = (pattern, branch) => ALL_BRANCHES.includes(pattern) || globExpression(pattern).test(`refs/heads/${branch}`)

const matchesBranch = (patterns, branch) => patterns.some((pattern) => matchesPattern(pattern, branch))

const branchScope = ({ conditions }) => {
  const { include = [], exclude = [] } = conditions?.ref_name ?? {}
  return { include, exclude }
}

const targetsBranch = (ruleset, branch) => {
  const { include, exclude } = branchScope(ruleset)
  return matchesBranch(include, branch) && !matchesBranch(exclude, branch)
}

const scopeProblem = ({ include, exclude }, branch) => {
  const classes = [...include, ...exclude].filter((pattern) => CHARACTER_CLASS.test(pattern))
  if (classes.length) return `The command does not match a pattern with [ or ]: ${classes.join(', ')}.`
  if (matchesBranch(exclude, branch)) return 'An exclude pattern matches the default branch.'
  if (!matchesBranch(include, branch)) return 'No include pattern matches the default branch.'
  return null
}

const patternList = (patterns) => patterns.join(', ') || 'none'

const scopeError = ({ include, exclude }, branch, problem) =>
  new Error(`The ${RULESET_NAME} ruleset does not cover the default branch ${branch}. Include patterns: ${patternList(include)}. Exclude patterns: ${patternList(exclude)}. ${problem} Change the branch patterns of the ruleset on GitHub, or run again with --reset to protect only the default branch.`)

const installedScope = (detail, branch) => {
  if (!detail?.conditions?.ref_name) return undefined
  const scope = branchScope(detail)
  const problem = scopeProblem(scope, branch)
  if (problem) throw scopeError(scope, branch, problem)
  return scope
}

const isBaseline = (ruleset) => ruleset.name === RULESET_NAME && ruleset.source_type === REPOSITORY && ruleset.target === 'branch'

const isOtherActive = (ruleset) => !isBaseline(ruleset) && ruleset.target === 'branch' && ruleset.enforcement === 'active'

export const otherRulesets = (gh, repo, branch, rulesets) =>
  rulesets
    .filter(isOtherActive)
    .filter((ruleset) => targetsBranch(read(gh, `repos/${repo}/rulesets/${ruleset.id}`) ?? {}, branch))
    .map((ruleset) => ruleset.name)

export const otherRulesetsLine = (names) =>
  `Other active rulesets on the default branch: ${names.join(', ')}. GitHub applies them together with ${RULESET_NAME}, and the strictest rule wins.`

const classicCheck = ({ context, app_id: appId }) => ({ context, appId: appId ?? undefined })

const anyAppCheck = (context) => ({ context, appId: undefined })

const classicChecks = (protection) => {
  const status = protection?.required_status_checks
  if (!status) return []
  return status.checks ? status.checks.map(classicCheck) : (status.contexts ?? []).map(anyAppCheck)
}

const classicForbiddenNote = (branch) =>
  `The command cannot read the classic branch protection of ${branch}, so the plan does not count its required checks.`

export const readClassicProtection = (gh, repo, branch) => {
  const path = `repos/${repo}/branches/${encodePath(branch)}/protection`
  const result = gh('GET', path)
  if (result.ok) return { checks: classicChecks(result.data), note: null }
  if (result.status === NOT_FOUND) return { checks: [], note: null }
  if (result.status === FORBIDDEN) return { checks: [], note: classicForbiddenNote(branch) }
  throw requestError('GET', path, result)
}

export const classicChecksLine = (checks) => `Required by classic branch protection: ${uniqueChecks(checks).map(checkSource).join(', ')}`

export const canMergeQueue = ({ isPublic, current }, installedQueue) => current.owner?.type === ORGANIZATION && (isPublic || installedQueue)

const NOTHING_INSTALLED = { approvals: 0, checks: [], mergeQueue: false, queue: {}, reviews: {}, otherRules: [], bypassActors: [], enforcement: DEFAULT_ENFORCEMENT }

export const findBaseline = (rulesets) => rulesets.find(isBaseline)

const isNamesake = (ruleset) => ruleset.name === RULESET_NAME && !isBaseline(ruleset)

const describeNamesake = ({ id, source_type, source, target }) => `ruleset ${id} (${source_type} ${source}, ${target})`

export const namesakeNote = (rulesets) => {
  const namesakes = rulesets.filter(isNamesake)
  if (!namesakes.length) return null
  return `The command does not change these rulesets with the name ${RULESET_NAME}: ${namesakes.map(describeNamesake).join(', ')}. It uses only the branch ruleset of the repo.`
}

export const ruleParameters = (rules, type) => rules.find((rule) => rule.type === type)?.parameters

export const ruleChecks = (rules) =>
  (ruleParameters(rules, 'required_status_checks')?.required_status_checks ?? []).map(({ context, integration_id }) => ({ context, appId: integration_id }))

const isManagedTitleCheck = ({ context, appId }) => context === TITLE_CHECK && appId === GITHUB_ACTIONS_APP_ID

const unmanagedRules = (rules) =>
  rules.filter((rule) => !MANAGED_RULE_TYPES.includes(rule.type)).map(({ type, parameters }) => (parameters === undefined ? { type } : { type, parameters }))

export const bypassActor = ({ actor_id, actor_type, bypass_mode }) => ({ actor_id, actor_type, bypass_mode })

export const describeActor = ({ actor_id, actor_type, bypass_mode }) => `${[actor_type, actor_id].filter((part) => part !== null && part !== undefined).join(' ')} (${bypass_mode})`

export const actorList = (actors) => actors.map(describeActor).join(', ') || 'none'

const installedRules = (gh, repo, { id }, branch) => {
  const detail = read(gh, `repos/${repo}/rulesets/${id}`)
  const rules = detail?.rules ?? []
  const reviews = ruleParameters(rules, 'pull_request') ?? {}
  return {
    scope: installedScope(detail, branch),
    approvals: reviews.required_approving_review_count ?? 0,
    checks: ruleChecks(rules).filter((check) => !isManagedTitleCheck(check)),
    mergeQueue: rules.some((rule) => rule.type === 'merge_queue'),
    queue: ruleParameters(rules, 'merge_queue') ?? {},
    reviews,
    otherRules: unmanagedRules(rules),
    bypassActors: (detail?.bypass_actors ?? []).map(bypassActor),
    enforcement: detail?.enforcement ?? DEFAULT_ENFORCEMENT,
    strict: ruleParameters(rules, 'required_status_checks')?.strict_required_status_checks_policy,
    skipOnCreate: ruleParameters(rules, 'required_status_checks')?.do_not_enforce_on_create,
  }
}

export const keptRules = (gh, repo, rulesets, { reset, branch }) => {
  const existing = findBaseline(rulesets)
  return existing && !reset ? installedRules(gh, repo, existing, branch) : NOTHING_INSTALLED
}

export const rulesetRequest = (repo, rulesets, rules) => {
  const existing = findBaseline(rulesets)
  const path = existing ? `repos/${repo}/rulesets/${existing.id}` : `repos/${repo}/rulesets`
  return { method: existing ? 'PUT' : 'POST', path, body: rulesetBody(rules) }
}

export const checkSource = ({ context, appId }) => {
  if (appId === undefined) return `${context} from any app`
  if (appId === GITHUB_ACTIONS_APP_ID) return `${context} from GitHub Actions (app ${appId})`
  return `${context} from app ${appId}`
}
