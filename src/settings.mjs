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

export const KEEPABLE_SETTINGS = ['has_projects', 'has_wiki']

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

const pullRequestRule = (approvals, installed) => ({
  type: 'pull_request',
  parameters: {
    ...installed,
    required_approving_review_count: approvals,
    dismiss_stale_reviews_on_push: false,
    require_code_owner_review: false,
    require_last_push_approval: false,
    required_review_thread_resolution: true,
    allowed_merge_methods: ['squash'],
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

const mergeQueueRule = (installed) => ({
  type: 'merge_queue',
  parameters: { ...QUEUE_DEFAULTS, ...supportedQueue(installed), merge_method: QUEUE_MERGE_METHOD },
})

const checkKey = ({ context, appId }) => `${appId}:${context}`

export function uniqueChecks(checks) {
  return [...new Map(checks.map((check) => [checkKey(check), check])).values()]
}

const statusCheck = ({ context, appId }) => (appId === undefined ? { context } : { context, integration_id: appId })

const statusChecks = (checks, kept) => uniqueChecks([...kept, ...checks]).map(statusCheck)

const statusChecksRule = (required, strict) => ({
  type: 'required_status_checks',
  parameters: {
    strict_required_status_checks_policy: strict,
    do_not_enforce_on_create: false,
    required_status_checks: required,
  },
})

export const MANAGED_RULE_TYPES = ['deletion', 'non_fast_forward', 'required_linear_history', 'pull_request', 'required_status_checks', 'merge_queue']

const DEFAULT_SCOPE = { include: ['~DEFAULT_BRANCH'], exclude: [] }

export function rulesetBody({ checks, kept = [], approvals, mergeQueue, queue = {}, reviews = {}, otherRules = [], scope = DEFAULT_SCOPE }) {
  const required = statusChecks(checks, kept)
  return {
    name: RULESET_NAME,
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [],
    conditions: { ref_name: scope },
    rules: [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      { type: 'required_linear_history' },
      pullRequestRule(approvals, reviews),
      ...(required.length ? [statusChecksRule(required, !mergeQueue)] : []),
      ...(mergeQueue ? [mergeQueueRule(queue)] : []),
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

export function settingsRequests(repo, { isPublic, lockActions, keep = [], securityFixes = true }) {
  const base = `repos/${repo}`
  return [
    { method: 'PATCH', path: base, body: withoutKept(keep) },
    { method: 'PUT', path: `${base}/vulnerability-alerts` },
    ...(securityFixes ? [{ method: 'PUT', path: `${base}/automated-security-fixes` }] : []),
    { method: 'PUT', path: `${base}/actions/permissions/workflow`, body: { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false } },
    ...(lockActions ? actionLockRequests(base) : []),
    ...(isPublic ? publicRequests(base) : []),
  ]
}
