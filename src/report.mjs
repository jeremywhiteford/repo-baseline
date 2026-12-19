import { BRANCH, SCOPE_WARNING, isStale } from './pulls.mjs'
import { readEnabled, readOptional } from './requests.mjs'
import { actorList, bypassActor, checkSource, classicChecksLine, describeActor, otherRulesetsLine, ruleChecks, ruleParameters } from './rulesets.mjs'
import { KEEP_ACTIONS, KEEP_REBASE, KEEP_SQUASH, RULESET_NAME, keptMergeMethods, uniqueChecks } from './settings.mjs'
import { TITLE_WORKFLOW } from './workflows.mjs'

const NO_CODEQL = 'The command skips code scanning with CodeQL, because CodeQL on a private repo needs a paid GitHub Code Security licence.'
const NO_SECRET_SCANNING = 'The command skips secret scanning and push protection, because they need a paid GitHub Secret Protection licence on a private repo.'
const NO_PRIVATE_REPORTING = 'The command skips private vulnerability reporting, because GitHub offers it only on a public repo.'
const PRIVATE_SKIP_NOTES = [NO_SECRET_SCANNING, NO_PRIVATE_REPORTING, NO_CODEQL]
const SECURITY_PR_NOTE = 'After the run, Dependabot can open one security PR for each known vulnerability, many of them in a few minutes.'
const COMPARE_GROUPS = [
  ['same', 'Same as the template'],
  ['missing', 'Missing'],
  ['different', 'Different from the template'],
]
const DIFFERENT_NOTE = 'A different file can hold a change that the repo made on purpose. Compare each different file with the template before you change it.'

const filesLine = (files, pending) => {
  if (!files.length) return 'The repo has every template file.'
  if (pending.url) return `The baseline PR is already open: ${pending.url}`
  if (pending.resumable) return `Open the baseline PR from the branch ${BRANCH}: ${files.map((file) => file.path).join(', ')}`
  if (pending.branchExists) return `The branch ${BRANCH} exists but has no open baseline PR to ${pending.base}, so the command adds no files. Rename the branch ${BRANCH} on GitHub, then run again.`
  return `Add in a PR: ${files.map((file) => file.path).join(', ')}`
}

const isFlat = (body) => Object.values(body).every((value) => typeof value !== 'object')

const changedFields = (body, current) =>
  Object.entries(body)
    .filter(([field, value]) => current[field] !== value)
    .map(([field, value]) => `${field}: ${current[field]} -> ${value}`)

const describeSettings = ({ method, path, body }, current) => `${method} ${path}: ${changedFields(body, current).join(', ')}`

const ENABLED = { enabled: true }
const VULNERABILITY_ALERTS = '/vulnerability-alerts'
const SECURITY_FIXES = '/automated-security-fixes'
const UNKNOWN = 'unknown'

export const isObject = (value) => value !== null && typeof value === 'object'

const containsList = (current, expected) =>
  Array.isArray(current) && current.length === expected.length && expected.every((item) => current.some((entry) => contains(entry, item)))

const contains = (current, expected) => {
  if (Array.isArray(expected)) return containsList(current, expected)
  if (isObject(expected)) return isObject(current) && Object.entries(expected).every(([field, value]) => contains(current[field], value))
  return current === expected
}

const readCurrent = (gh, { method, path }, { repo, current }) => {
  if (path === `repos/${repo}`) return current
  if (method === 'POST') return null
  if (path.endsWith(VULNERABILITY_ALERTS)) return readEnabled(gh, path)
  return readOptional(gh, path)
}

export const readStates = (gh, { repo, state, requests }) =>
  requests.map((request) => ({ request, current: readCurrent(gh, request, { repo, current: state.current }) }))

export const needsWrite = ({ request, current }) => !contains(current, request.body ?? ENABLED)

const listText = (items) => items.join(', ') || 'none'

const valueText = (value) => {
  if (Array.isArray(value) && value.every((item) => typeof item !== 'object')) return listText(value)
  return isObject(value) ? JSON.stringify(value) : String(value)
}

const statusCheckText = (checks) => listText(checks.map(({ context, integration_id }) => checkSource({ context, appId: integration_id })))

const NAMED_PARAMETERS = {
  required_approving_review_count: ['approvals', String],
  allowed_merge_methods: ['merge methods', listText],
  required_status_checks: ['checks', statusCheckText],
}

const parameterText = (parameters) => {
  const named = Object.entries(NAMED_PARAMETERS).filter(([field]) => field in parameters).map(([field, [label, text]]) => `${label} ${text(parameters[field])}`)
  const others = Object.entries(parameters).filter(([field]) => !(field in NAMED_PARAMETERS)).map(([field, value]) => `${field} ${valueText(value)}`)
  return [...named, ...others].join(', ')
}

const ruleLine = ({ type, parameters }) => (parameters ? `  rule ${type}: ${parameterText(parameters)}` : `  rule ${type}`)

const RULESET_ACTIONS = { POST: 'create', PUT: 'update' }

export const rulesetLines = ({ method, path, body }) => [
  `${method} ${path}: ${RULESET_ACTIONS[method]} the ${body.name} ruleset`,
  `  enforcement: ${body.enforcement}`,
  `  bypass actors: ${actorList(body.bypass_actors)}`,
  `  branches: include ${listText(body.conditions.ref_name.include)}, exclude ${listText(body.conditions.ref_name.exclude)}`,
  ...body.rules.map(ruleLine),
]

const isRulesetWrite = ({ path }, repo) => path === `repos/${repo}/rulesets` || path.startsWith(`repos/${repo}/rulesets/`)

const isRepoPatch = ({ method, path }, repo) => method === 'PATCH' && path === `repos/${repo}`

const noChangeLine = (request, repo) => {
  const { method, path, body } = request
  if (!isRepoPatch(request, repo)) return `${method} ${path}: no change`
  return `${method} ${path}: no change (${Object.keys(body).join(', ')})`
}

const describe = (request, { repo, current }) => {
  const { method, path, body } = request
  if (contains(current, body ?? ENABLED)) return [noChangeLine(request, repo)]
  if (path.endsWith(SECURITY_FIXES)) return [`${method} ${path}: enabled: ${current?.enabled ?? UNKNOWN} -> true`]
  if (!body) return [`${method} ${path}`]
  if (isRepoPatch(request, repo) && isFlat(body)) return [describeSettings(request, current)]
  if (isRulesetWrite(request, repo)) return rulesetLines(request)
  return [`${method} ${path} ${JSON.stringify(body)}`]
}

const turnsOnSecurityFixes = (described) =>
  described.some(({ request, current }) => request.path.endsWith(SECURITY_FIXES) && !contains(current, ENABLED))

const titleChecksLine = (titleChecks) =>
  `A workflow on the default branch already checks the PR title: ${titleChecks.join(', ')}. With ${TITLE_WORKFLOW}, each PR runs two title checks. Remove the other check, because the command adds ${TITLE_WORKFLOW} again when it is missing.`

const requiredChecksLine = (checks) => `Required checks: ${uniqueChecks(checks).map(checkSource).join(', ')}`

const PROTECTION_SETTINGS = ['dismiss_stale_reviews_on_push', 'require_code_owner_review', 'require_last_push_approval', 'required_review_thread_resolution', 'strict_required_status_checks_policy']

const GITHUB_DEFAULTS = { require_extra_approval_for_unattributed_changes: true }

const isPlainObject = (value) => isObject(value) && !Array.isArray(value)

const isEmptySetting = (value) =>
  value === false || value === null || value === 0 || (Array.isArray(value) && value.length === 0) || (isPlainObject(value) && Object.values(value).every(isEmptySetting))

const isGitHubDefault = (field, value) => isEmptySetting(value) || GITHUB_DEFAULTS[field] === value

const removedSetting = (type, field, before, after) => {
  if (!(field in after)) return isGitHubDefault(field, before) ? null : `${type}.${field}`
  if (PROTECTION_SETTINGS.includes(field) && before === true && after[field] !== true) return `${type}.${field} (true -> ${after[field]})`
  if (field === 'required_approving_review_count' && after[field] < before) return `${type}.${field} (${before} -> ${after[field]})`
  return null
}

const removedSettings = (before, after) =>
  before.flatMap(({ type, parameters = {} }) => {
    const kept = ruleParameters(after, type)
    if (!kept) return []
    return Object.entries(parameters).map(([field, value]) => removedSetting(type, field, value, kept)).filter(Boolean)
  })

const removedPatterns = (kind, before = [], after = []) => before.filter((pattern) => !after.includes(pattern)).map((pattern) => `${kind} ${pattern}`)

const scopeRemovals = (before, after) => {
  const { include, exclude } = before?.ref_name ?? {}
  return [...removedPatterns('include', include, after.ref_name.include), ...removedPatterns('exclude', exclude, after.ref_name.exclude)]
}

const ruleRemovals = (before, after) => {
  const types = new Set(after.map((rule) => rule.type))
  const keys = new Set(ruleChecks(after).map(checkSource))
  return [
    ...before.filter((rule) => !types.has(rule.type)).map((rule) => `rule ${rule.type}`),
    ...ruleChecks(before).map(checkSource).filter((source) => !keys.has(source)).map((source) => `check ${source}`),
    ...removedSettings(before, after),
  ]
}

const actorKey = (actor) => describeActor(bypassActor(actor))

const bypassRemovals = (before = [], after) => {
  const kept = new Set(after.map(actorKey))
  return before.filter((actor) => !kept.has(actorKey(actor))).map((actor) => `bypass actor ${describeActor(actor)}`)
}

const isRulesetUpdate = ({ request, current }, repo) => request.method === 'PUT' && request.path.startsWith(`repos/${repo}/rulesets/`) && current !== null

const removalLines = (described, repo) =>
  described
    .filter((entry) => isRulesetUpdate(entry, repo) && needsWrite(entry))
    .map(({ request, current }) => [
      ...ruleRemovals(current.rules ?? [], request.body.rules),
      ...scopeRemovals(current.conditions, request.body.conditions),
      ...bypassRemovals(current.bypass_actors, request.body.bypass_actors),
    ])
    .filter((removals) => removals.length)
    .map((removals) => `Removes from the ${RULESET_NAME} ruleset: ${removals.join(', ')}`)

const APPROVAL_COUNT = 'required_approving_review_count'

const raisedApprovals = (before, after) => {
  const installed = ruleParameters(before, 'pull_request')?.[APPROVAL_COUNT]
  const wanted = ruleParameters(after, 'pull_request')?.[APPROVAL_COUNT]
  return installed !== undefined && wanted > installed ? [`pull_request.${APPROVAL_COUNT} (${installed} -> ${wanted})`] : []
}

const ruleAdditions = (before, after) => {
  const types = new Set(before.map((rule) => rule.type))
  const keys = new Set(ruleChecks(before).map(checkSource))
  return [
    ...after.filter((rule) => !types.has(rule.type)).map((rule) => `rule ${rule.type}`),
    ...ruleChecks(after).map(checkSource).filter((source) => !keys.has(source)).map((source) => `check ${source}`),
    ...raisedApprovals(before, after),
  ]
}

const additionLines = (described, repo) =>
  described
    .filter((entry) => isRulesetUpdate(entry, repo) && needsWrite(entry))
    .map(({ request, current }) => ruleAdditions(current.rules ?? [], request.body.rules))
    .filter((additions) => additions.length)
    .map((additions) => `Adds to the ${RULESET_NAME} ruleset: ${additions.join(', ')}`)

const queueChanges = (before, after) => {
  const installed = ruleParameters(before, 'merge_queue')
  const wanted = ruleParameters(after, 'merge_queue')
  if (!installed || !wanted) return []
  return Object.entries(wanted)
    .filter(([field, value]) => field in installed && installed[field] !== value)
    .map(([field, value]) => `merge_queue.${field} (${installed[field]} -> ${value})`)
}

const queueChangeLines = (described, repo) =>
  described
    .filter((entry) => isRulesetUpdate(entry, repo) && needsWrite(entry))
    .map(({ request, current }) => queueChanges(current.rules ?? [], request.body.rules))
    .filter((changes) => changes.length)
    .map((changes) => `Changes the merge queue: ${changes.join(', ')}`)

const TIGHTENED_SETTINGS = [
  ['required_status_checks', 'strict_required_status_checks_policy', false, true],
  ['pull_request', 'required_review_thread_resolution', false, true],
  ['pull_request', 'dismiss_stale_reviews_on_push', false, true],
  ['pull_request', 'require_last_push_approval', false, true],
  ['required_status_checks', 'do_not_enforce_on_create', true, false],
]

const settingChange = (before, after, [type, field, from, to]) =>
  ruleParameters(before, type)?.[field] === from && ruleParameters(after, type)?.[field] === to ? [`${type}.${field} (${from} -> ${to})`] : []

const tightenedSettings = (before, after) => TIGHTENED_SETTINGS.flatMap((setting) => settingChange(before, after, setting))

const enforcementChange = (before, after) => (before !== undefined && before !== after ? [`enforcement (${before} -> ${after})`] : [])

const policyChanges = ({ request, current }) => [...enforcementChange(current.enforcement, request.body.enforcement), ...tightenedSettings(current.rules ?? [], request.body.rules)]

const enforcementLines = (described, repo) =>
  described
    .filter((entry) => isRulesetUpdate(entry, repo) && needsWrite(entry))
    .map(policyChanges)
    .filter((changes) => changes.length)
    .map((changes) => `Changes the ${RULESET_NAME} ruleset: ${changes.join(', ')}`)

const keptPolicyLine = ({ enforcement, bypassActors }) => `Kept from the ${RULESET_NAME} ruleset: enforcement ${enforcement}, bypass actors ${actorList(bypassActors)}`

const methodSources = (methods, kept) => {
  const defaults = methods.filter((method) => !kept.includes(method))
  if (!defaults.length) return 'They follow the merge settings that --keep keeps.'
  const keptPart = kept.length ? `Kept by --keep: ${kept.join(', ')}. ` : ''
  return `${keptPart}From the baseline default: ${defaults.join(', ')}.`
}

const mergeMethodsLine = (methods, kept) => `Merge methods of the ${RULESET_NAME} ruleset: ${methods.join(', ')}. ${methodSources(methods, kept)}`

const KEPT_ACTIONS = `${KEEP_ACTIONS} (the Actions permissions, with no action lock)`

const keptSetting = (field, current) => (field === KEEP_ACTIONS ? KEPT_ACTIONS : `${field} (${current[field]})`)

const keptLine = (keep, current) => `Kept by --keep: ${keep.map((field) => keptSetting(field, current)).join(', ')}`

const PLAN_GROUPS = [
  ['changes', 'Changes:'],
  ['unchanged', 'No change:'],
  ['warnings', 'Warnings:'],
  ['notes', 'Notes:'],
]

const filesGroup = (files, pending) => {
  if (!files.length) return 'unchanged'
  return pending.url || isStale(pending) ? 'notes' : 'changes'
}

const requestLines = (described, repo, wanted) =>
  described.filter((entry) => needsWrite(entry) === wanted).flatMap(({ request, current }) => describe(request, { repo, current }))

const changeLines = (described, { repo, files, pending }) => [
  ...(filesGroup(files, pending) === 'changes' ? [filesLine(files, pending)] : []),
  ...requestLines(described, repo, true),
  ...additionLines(described, repo),
  ...removalLines(described, repo),
  ...queueChangeLines(described, repo),
  ...enforcementLines(described, repo),
]

const unchangedLines = (described, { repo, files, pending }) => [...(filesGroup(files, pending) === 'unchanged' ? [filesLine(files, pending)] : []), ...requestLines(described, repo, false)]

const warningLines = ({ warnings, titleChecks, missingScope }) => [...(missingScope ? [SCOPE_WARNING] : []), ...warnings, ...(titleChecks.length ? [titleChecksLine(titleChecks)] : [])]

const noteLines = (described, { state, files, pending, keep, methods, policy, required = [], classic = [], others = [], violations, notes }) =>
  [
    filesGroup(files, pending) === 'notes' ? filesLine(files, pending) : null,
    policy ? keptPolicyLine(policy) : null,
    required.length ? requiredChecksLine(required) : null,
    classic.length ? classicChecksLine(classic) : null,
    keep.length ? keptLine(keep, state.current) : null,
    keepsMergeSetting(keep) ? mergeMethodsLine(methods, keptMergeMethods(state.current, keep)) : null,
    turnsOnSecurityFixes(described) ? SECURITY_PR_NOTE : null,
    ...(state.isPublic ? [] : PRIVATE_SKIP_NOTES),
    others.length ? otherRulesetsLine(others) : null,
    violations.length ? `Action permissions not changed because of: ${violations.join(', ')}.` : null,
    ...notes,
  ].filter(Boolean)

const PRIVATE_SKIP_SUMMARY =
  'Skipped on a private repo: secret scanning and push protection (paid GitHub Secret Protection licence), private vulnerability reporting (public repos only), and code scanning with CodeQL (paid GitHub Code Security licence).'

const ACTION_LABELS = [
  ['/actions/permissions/workflow', 'Make the workflow token read-only, and stop workflows from approving PRs'],
  ['/actions/permissions/selected-actions', 'Allow only the actions that GitHub owns'],
  ['/actions/permissions', 'Require each action to be pinned to a full commit SHA'],
  [VULNERABILITY_ALERTS, 'Turn on Dependabot alerts'],
  [SECURITY_FIXES, 'Turn on Dependabot security updates'],
  ['/private-vulnerability-reporting', 'Turn on private vulnerability reporting'],
  ['/code-scanning/default-setup', 'Turn on code scanning with CodeQL'],
]

const AUTO_MERGE_FIELD = 'allow_auto_merge'
const SECRET_SCANNING_FIELD = 'security_and_analysis'
const DETAIL_INDENT = '     '

const indented = (lines) => lines.map((line) => `${DETAIL_INDENT}${line}`)

const repoPatchLines = ({ body }, current) => {
  if (AUTO_MERGE_FIELD in body) return ['Turn on auto-merge']
  if (SECRET_SCANNING_FIELD in body) return ['Turn on secret scanning and push protection']
  return ['Change the repo settings:', ...indented(changedFields(body, current))]
}

const rulesetSummary = (entry, repo) => {
  const [, ...details] = rulesetLines(entry.request)
  const extras = [...additionLines([entry], repo), ...removalLines([entry], repo), ...queueChangeLines([entry], repo), ...enforcementLines([entry], repo)]
  const verb = entry.request.method === 'POST' ? 'Create' : 'Update'
  return [`${verb} the ${RULESET_NAME} ruleset`, ...indented([...details.map((line) => line.trim()), ...extras])]
}

const changeSummary = (entry, repo) => {
  const { request, current } = entry
  if (isRulesetWrite(request, repo)) return rulesetSummary(entry, repo)
  if (isRepoPatch(request, repo)) return repoPatchLines(request, current)
  const label = ACTION_LABELS.find(([suffix]) => request.path.endsWith(suffix))
  return label ? [label[1]] : describe(request, { repo, current })
}

const summaryFilesLines = (files, pending) => (pending.resumable || pending.branchExists ? [filesLine(files, pending)] : ['Open a PR that adds:', ...indented(files.map((file) => file.path))])

const numbered = (items) => items.flatMap(([first, ...rest], index) => [`  ${index + 1}. ${first}`, ...rest])

const summaryChanges = (described, { repo, files, pending }) =>
  numbered([...(filesGroup(files, pending) === 'changes' ? [summaryFilesLines(files, pending)] : []), ...described.filter(needsWrite).map((entry) => changeSummary(entry, repo))])

const unchangedCount = (described, { files, pending }) => described.filter((entry) => !needsWrite(entry)).length + (filesGroup(files, pending) === 'unchanged' ? 1 : 0)

const unchangedSummary = (count) => (count ? [`No change: ${count} ${count === 1 ? 'request already matches' : 'requests already match'} the baseline. Run with --verbose to list them.`] : [])

const summaryNotes = (described, plan) => {
  const notes = noteLines(described, plan).filter((line) => !PRIVATE_SKIP_NOTES.includes(line))
  return plan.state.isPublic ? notes : [...notes, PRIVATE_SKIP_SUMMARY]
}

const logGroups = (log, groups) =>
  groups
    .filter(([, lines]) => lines.length)
    .forEach(([heading, lines], index) => {
      if (index > 0) log('')
      if (heading) log(heading)
      for (const line of lines) log(line)
    })

const reportSummary = (log, described, plan) =>
  logGroups(log, [
    ['Notes:', summaryNotes(described, plan)],
    [null, unchangedSummary(unchangedCount(described, plan))],
    ['Warnings:', warningLines(plan)],
    [`Changes to ${plan.repo}:`, summaryChanges(described, plan)],
  ])

const reportVerbose = (log, described, plan) => {
  const groups = { changes: changeLines(described, plan), unchanged: unchangedLines(described, plan), warnings: warningLines(plan), notes: noteLines(described, plan) }
  const shown = PLAN_GROUPS.filter(([key]) => groups[key].length)
  shown.forEach(([key, heading], index) => {
    if (index > 0) log('')
    log(heading)
    for (const line of groups[key]) log(line)
  })
}

export const reportPlan = (log, described, plan, { verbose = false } = {}) => (verbose ? reportVerbose : reportSummary)(log, described, plan)

const keepsMergeSetting = (keep) => keep.includes(KEEP_REBASE) || keep.includes(KEEP_SQUASH)

export const reportComparison = (log, results) => {
  for (const [status, label] of COMPARE_GROUPS) {
    const paths = results.filter((result) => result.status === status).map((result) => result.path)
    if (paths.length) log(`${label}: ${paths.join(', ')}`)
  }
  if (results.some((result) => result.status === 'different')) log(DIFFERENT_NOTE)
}
