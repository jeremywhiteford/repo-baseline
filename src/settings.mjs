export const RULESET_NAME = 'baseline'
export const TITLE_CHECK = 'Conventional Commits'

export const GITHUB_ACTIONS_APP_ID = 15368

const REPO_SETTINGS = {
  allow_squash_merge: true,
  allow_merge_commit: false,
  allow_rebase_merge: false,
  squash_merge_commit_title: 'PR_TITLE',
  squash_merge_commit_message: 'PR_BODY',
  delete_branch_on_merge: true,
  has_wiki: false,
  has_projects: false,
}

export const KEEP_REBASE = 'allow_rebase_merge'
export const KEEP_SQUASH = 'allow_squash_merge'
export const KEEP_ACTIONS = 'actions'
export const KEEPABLE_SETTINGS = [KEEP_REBASE, KEEP_SQUASH, 'has_projects', 'has_wiki', KEEP_ACTIONS]

const MERGE_SETTINGS = [
  ['squash', 'allow_squash_merge'],
  ['merge', 'allow_merge_commit'],
  ['rebase', 'allow_rebase_merge'],
]

const allowedAfterRun = (field, current, keep) => (keep.includes(field) ? current[field] === true : REPO_SETTINGS[field])

export function mergeMethods(current, keep = []) {
  return MERGE_SETTINGS.filter(([, field]) => allowedAfterRun(field, current, keep)).map(([method]) => method)
}

export function keptMergeMethods(current, keep = []) {
  return MERGE_SETTINGS.filter(([, field]) => keep.includes(field) && current[field] === true).map(([method]) => method)
}

const DEFAULT_MERGE_METHODS = ['squash']

const withoutKept = (keep) => Object.fromEntries(Object.entries(REPO_SETTINGS).filter(([field]) => !keep.includes(field)))

const SECRET_SCANNING = {
  security_and_analysis: {
    secret_scanning: { status: 'enabled' },
    secret_scanning_push_protection: { status: 'enabled' },
  },
}

const CODEQL_DEFAULT_SETUP = { state: 'configured' }

const REVIEW_PROTECTIONS = ['dismiss_stale_reviews_on_push', 'require_code_owner_review', 'require_last_push_approval']

const reviewsTurnedOn = (installed) => Object.fromEntries(REVIEW_PROTECTIONS.filter((field) => installed[field] === true).map((field) => [field, true]))

const pullRequestRule = (approvals, installed, methods) => ({
  type: 'pull_request',
  parameters: {
    ...installed,
    required_approving_review_count: approvals,
    dismiss_stale_reviews_on_push: false,
    require_code_owner_review: false,
    require_last_push_approval: false,
    required_review_thread_resolution: installed.required_review_thread_resolution ?? true,
    allowed_merge_methods: methods,
    ...reviewsTurnedOn(installed),
  },
})

export const QUEUE_MERGE_METHOD = 'SQUASH'

const QUEUE_DEFAULTS = {
  check_response_timeout_minutes: 60,
  grouping_strategy: 'ALLGREEN',
  max_entries_to_build: 5,
  max_entries_to_merge: 5,
  merge_method: QUEUE_MERGE_METHOD,
  min_entries_to_merge: 1,
  min_entries_to_merge_wait_minutes: 5,
}

const supportedQueue = (installed) => Object.fromEntries(Object.entries(installed).filter(([field]) => field in QUEUE_DEFAULTS))

const QUEUE_METHODS = { squash: 'SQUASH', merge: 'MERGE', rebase: 'REBASE' }

export function queueMergeMethod(installed, methods) {
  const allowed = methods.map((method) => QUEUE_METHODS[method])
  if (allowed.includes(installed.merge_method)) return installed.merge_method
  return allowed.includes(QUEUE_MERGE_METHOD) ? QUEUE_MERGE_METHOD : QUEUE_METHODS.rebase
}

const mergeQueueRule = (installed, methods) => ({
  type: 'merge_queue',
  parameters: { ...QUEUE_DEFAULTS, ...supportedQueue(installed), merge_method: queueMergeMethod(installed, methods) },
})

const checkKey = ({ context, appId }) => `${appId}:${context}`

export function uniqueChecks(checks) {
  return [...new Map(checks.map((check) => [checkKey(check), check])).values()]
}

const statusCheck = ({ context, appId }) => (appId === undefined ? { context } : { context, integration_id: appId })

const statusChecks = (checks, kept) => uniqueChecks([...kept, ...checks]).map(statusCheck)

const statusChecksRule = (required, strict, skipOnCreate) => ({
  type: 'required_status_checks',
  parameters: {
    strict_required_status_checks_policy: strict,
    do_not_enforce_on_create: skipOnCreate ?? false,
    required_status_checks: required,
  },
})

export const MANAGED_RULE_TYPES = ['deletion', 'non_fast_forward', 'required_linear_history', 'pull_request', 'required_status_checks', 'merge_queue']

const DEFAULT_SCOPE = { include: ['~DEFAULT_BRANCH'], exclude: [] }

export const DEFAULT_ENFORCEMENT = 'active'

export function rulesetBody({ checks, kept = [], approvals, mergeQueue, queue = {}, reviews = {}, otherRules = [], scope = DEFAULT_SCOPE, mergeMethods: methods = DEFAULT_MERGE_METHODS, bypassActors = [], enforcement = DEFAULT_ENFORCEMENT, strict, skipOnCreate }) {
  const required = statusChecks(checks, kept)
  return {
    name: RULESET_NAME,
    target: 'branch',
    enforcement,
    bypass_actors: bypassActors,
    conditions: { ref_name: scope },
    rules: [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      { type: 'required_linear_history' },
      pullRequestRule(approvals, reviews, methods),
      ...(required.length ? [statusChecksRule(required, mergeQueue ? false : (strict ?? false), skipOnCreate)] : []),
      ...(mergeQueue ? [mergeQueueRule(queue, methods)] : []),
      ...otherRules,
    ],
  }
}

const publicRequests = (base) => [
  { method: 'PATCH', path: base, body: SECRET_SCANNING },
  { method: 'PUT', path: `${base}/private-vulnerability-reporting` },
  { method: 'PATCH', path: `${base}/code-scanning/default-setup`, body: CODEQL_DEFAULT_SETUP },
]

const actionLockRequests = (base) => [
  { method: 'PUT', path: `${base}/actions/permissions`, body: { enabled: true, allowed_actions: 'selected', sha_pinning_required: true } },
  { method: 'PUT', path: `${base}/actions/permissions/selected-actions`, body: { github_owned_allowed: true, verified_allowed: false, patterns_allowed: [] } },
]

export function autoMergeRequest(repo) {
  return { method: 'PATCH', path: `repos/${repo}`, body: { allow_auto_merge: true } }
}

export const isActionsLock = ({ method, path }, repo) => method === 'PUT' && actionLockRequests(`repos/${repo}`).some((lock) => lock.path === path)

export function settingsRequests(repo, { keep = [], securityFixes = true }) {
  const base = `repos/${repo}`
  return [
    { method: 'PATCH', path: base, body: withoutKept(keep) },
    { method: 'PUT', path: `${base}/vulnerability-alerts` },
    ...(securityFixes ? [{ method: 'PUT', path: `${base}/automated-security-fixes` }] : []),
  ]
}

export function actionsRequests(repo, { lockActions }) {
  const base = `repos/${repo}`
  return [
    { method: 'PUT', path: `${base}/actions/permissions/workflow`, body: { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false } },
    ...(lockActions ? actionLockRequests(base) : []),
  ]
}

export function securityRequests(repo, { isPublic }) {
  return isPublic ? publicRequests(`repos/${repo}`) : []
}
