import { actionReferences, actionViolations, describeViolation } from './actions.mjs'
import { hasMergeGroupTrigger, hasPullRequestTrigger, jobNames } from './jobs.mjs'
import { DEFAULT_ENFORCEMENT, GITHUB_ACTIONS_APP_ID, KEEPABLE_SETTINGS, MANAGED_RULE_TYPES, RULESET_NAME, TITLE_CHECK, autoMergeRequest, mergeMethods, queueMergeMethod, rulesetBody, settingsRequests, uniqueChecks } from './settings.mjs'
import { compareFiles, missingFiles, readTemplateFiles, withoutSection } from './template.mjs'

export const USAGE = `Usage: repo-baseline <owner/repo> [--check <name>]... [--app-check <app-id>:<name>]... [--approvals <n>] [--merge-queue] [--keep ${KEEPABLE_SETTINGS.join('|')}]... [--reset] [--dry-run] [--compare]`

const BRANCH = 'repo-baseline'
const TITLE_WORKFLOW = '.github/workflows/conventional-commits.yml'
const NO_BRANCH = { branchExists: false }
const PR_TITLE = 'ci: add the repo baseline'
const AUTO_MERGE_WORKFLOW = '.github/workflows/dependabot-auto-merge.yml'
const SECURITY_POLICY = 'SECURITY.md'
const CONTRIBUTING_GUIDE = 'CONTRIBUTING.md'
const BRANCH_RULES = '## Branch rules'
const REPO_NAME = /^[\w.-]+\/[\w.-]+$/
const APPROVALS = /^(\d|10)$/
const APP_CHECK = /^([1-9]\d*):(.+)$/
const ORGANIZATION = 'Organization'
const EMPTY_REPO = 409
const FORBIDDEN = 403
const NOT_FOUND = 404
const PLAN_LIMIT = 'Upgrade to GitHub Pro or make this repository public'
const NO_RULESETS = 'The default branch gets no ruleset, because rulesets on a private repo need a paid GitHub plan: GitHub Pro, Team, or Enterprise. The command also leaves out Dependabot auto-merge, because no required check gates the merge. Upgrade the plan of the owner, or make the repo public, then run again.'
const NO_CODEQL = 'The command skips code scanning with CodeQL, because CodeQL on a private repo needs a paid GitHub Code Security licence.'
const NO_SECRET_SCANNING = 'The command skips secret scanning and push protection, because they need a paid GitHub Secret Protection licence on a private repo.'
const NO_PRIVATE_REPORTING = 'The command skips private vulnerability reporting, because GitHub offers it only on a public repo.'
const PRIVATE_SKIP_NOTES = [NO_SECRET_SCANNING, NO_PRIVATE_REPORTING, NO_CODEQL]
const FORMATTER_NOTE = 'The files use the Prettier defaults. If a format check fails, run the formatter of the repo on this branch and push the result.'
const SECURITY_PR_NOTE = 'After the run, Dependabot can open one security PR for each known vulnerability, many of them in a few minutes.'
const TITLE_CHECK_ACTIONS = ['amannn/action-semantic-pull-request', 'deepakputhraya/action-pr-title']
const NO_MERGE_QUEUE = 'The ruleset gets no merge queue, so each PR branch must still be up to date. A merge queue needs a public repo that an organization owns.'
const DEFERRED_AUTO_MERGE = 'The command does not turn on auto-merge yet, because the baseline ruleset requires no check.'
const LEFT_OUT_WORKFLOW = `The baseline PR leaves out ${AUTO_MERGE_WORKFLOW}, because the repo already allows auto-merge and the baseline ruleset requires no check. With the workflow, Dependabot PRs merge with no check. A later run with a required check adds the workflow in a new PR.`
const UNGATED_WORKFLOW = `${AUTO_MERGE_WORKFLOW} can merge Dependabot PRs with no required check, because the repo allows auto-merge and the baseline ruleset requires no check.`
const MERGE_THEN_RERUN = 'Merge the baseline PR, or give a check with --check, then run again.'
const CHECK_THEN_RERUN = 'Give a check with --check, then run again.'
const WORKFLOW_SCOPE = 'GitHub refused the baseline files. Adding a file under .github/workflows needs the workflow scope. Run gh auth refresh -s workflow, then run again.'

const KEEP_REBASE = 'allow_rebase_merge'
const KEEP_SQUASH = 'allow_squash_merge'
const NO_MERGE_METHOD = `The kept merge settings leave no merge method. Keep ${KEEP_REBASE} on a repo that allows rebase merge, or remove --keep ${KEEP_SQUASH}, then run again.`

const COMPARE_CONFLICT = '--compare changes nothing, so it takes no --check, --app-check, --approvals, --merge-queue, --keep, or --reset.'
const COMPARE_GROUPS = [
  ['same', 'Same as the template'],
  ['missing', 'Missing'],
  ['different', 'Different from the template'],
]
const DIFFERENT_NOTE = 'A different file can hold a change that the repo made on purpose. Compare each different file with the template before you change it.'

const usageError = (reason) => new Error(`${reason}\n${USAGE}`)

const requestError = (method, path, { status, message }) =>
  new Error(`${method} ${path} failed with HTTP ${status}${message ? `: ${message}` : ''}`)

const actionsCheck = (context) => ({ context, appId: GITHUB_ACTIONS_APP_ID })

const parseAppCheck = (value) => {
  const match = APP_CHECK.exec(value ?? '')
  if (!match) throw usageError('--app-check needs a GitHub App ID and a check name, such as 9876:Tests.')
  return { context: match[2], appId: Number(match[1]) }
}

const parseApprovals = (value) => {
  if (!APPROVALS.test(value ?? '')) throw usageError('--approvals needs a whole number from 0 to 10.')
  return Number(value)
}

const parseKeep = (value) => {
  if (!KEEPABLE_SETTINGS.includes(value)) throw usageError(`--keep needs one of: ${KEEPABLE_SETTINGS.join(', ')}.`)
  return value
}

const changesRepo = ({ checks, approvals, mergeQueue, reset, keep }) =>
  checks.length > 0 || approvals !== undefined || mergeQueue || reset || keep.length > 0

export function parseArgs(argv) {
  const options = { repo: undefined, checks: [], dryRun: false, approvals: undefined, mergeQueue: false, reset: false, keep: [], compare: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--compare') options.compare = true
    else if (arg === '--merge-queue') options.mergeQueue = true
    else if (arg === '--reset') options.reset = true
    else if (arg === '--check') {
      const name = argv[index + 1]
      if (!name || name.startsWith('--')) throw usageError('--check needs a check name.')
      options.checks.push(actionsCheck(name))
      index += 1
    } else if (arg === '--app-check') {
      options.checks.push(parseAppCheck(argv[index + 1]))
      index += 1
    } else if (arg === '--keep') {
      options.keep.push(parseKeep(argv[index + 1]))
      index += 1
    } else if (arg === '--approvals') {
      options.approvals = parseApprovals(argv[index + 1])
      index += 1
    } else if (arg.startsWith('--')) throw usageError(`Unknown option: ${arg}`)
    else if (options.repo) throw usageError('Give only one repo.')
    else options.repo = arg
  }
  if (!REPO_NAME.test(options.repo ?? '')) throw usageError('Give the repo as owner/repo.')
  if (options.compare && changesRepo(options)) throw usageError(COMPARE_CONFLICT)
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

const requireAdmin = (gh, repo, info) => {
  if (info.permissions?.admin === true) return
  const login = read(gh, 'user')?.login ?? 'in use'
  throw new Error(`The gh account ${login} has no admin access to ${repo}. Log in to gh with an account that has admin access, then run again.`)
}

const readHead = (gh, repo, branch) => {
  const path = `repos/${repo}/git/ref/heads/${branch}`
  const result = gh('GET', path)
  if (result.ok) return result.data
  if (result.status === NOT_FOUND || result.status === EMPTY_REPO) return null
  throw requestError('GET', path, result)
}

const repoState = (gh, repo) => {
  const info = read(gh, `repos/${repo}`)
  if (!info) throw new Error(`Cannot find ${repo}. Check the name and your gh login.`)
  requireAdmin(gh, repo, info)
  const branch = info.default_branch
  const head = branch && readHead(gh, repo, branch)
  if (!head) throw new Error(`${repo} has no commits. Create it with a README first, for example gh repo create --add-readme.`)
  return { branch, headSha: head.object.sha, isPublic: info.visibility === 'public', current: info }
}

const decode = (content) => Buffer.from(content, 'base64').toString('utf8')

const YAML_FILE = /\.ya?ml$/

const isLocalAction = (reference) => reference.startsWith('./') && !YAML_FILE.test(reference)

const readFile = ({ gh, repo, branch }, path) => {
  const file = read(gh, `repos/${repo}/contents/${path}?ref=${branch}`)
  return file && { ...file, path }
}

const readText = (context, path) => {
  const file = readFile(context, path)
  return file ? decode(file.content) : null
}

const referencesIn = (text) => {
  try {
    return { references: actionReferences(text) }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    return { references: [], problem: error.message }
  }
}

const scanText = (context, path, text) => {
  const { references, problem } = referencesIn(text)
  if (problem) return [`${path} (cannot parse: ${problem})`]
  return [...actionViolations(references).map(describeViolation), ...references.filter(isLocalAction).flatMap((reference) => scanLocalAction(context, reference))]
}

const scanFile = (context, file) =>
  file.encoding === 'none' ? [`${file.path} (over 1 MB, not scanned)`] : scanText(context, file.path, decode(file.content))

const scanLocalAction = (context, reference) => {
  const folder = reference.slice(2).replace(/\/$/, '')
  if (context.visited.has(folder)) return []
  context.visited.add(folder)
  const file = readFile(context, `${folder}/action.yml`) ?? readFile(context, `${folder}/action.yaml`)
  return file ? scanFile(context, file) : [`${reference} (no action.yml)`]
}

const isTitleCheckAction = (reference) => TITLE_CHECK_ACTIONS.includes(reference.split('@')[0].toLowerCase())

const titleChecksIn = (file) =>
  file.encoding === 'none' ? [] : referencesIn(decode(file.content)).references.filter(isTitleCheckAction).map((reference) => `${file.path} (${reference})`)

const reportsTitleCheck = (file) => {
  if (file.path === TITLE_WORKFLOW || file.encoding === 'none') return false
  const text = decode(file.content)
  return hasPullRequestTrigger(text) && jobNames(text).includes(TITLE_CHECK)
}

const PERMISSIONS = /^\s*permissions:/m
const PUSH_PATTERNS = ['changesets/action', 'semantic-release']
const GIT_PUSH = /git push[^\n;&|]*/g
const TAGS_OPTION = '--tags'
const TAG_REF = 'refs/tags/'
const BRANCH_REF = 'refs/heads/'
const EXPRESSION = /\$\{\{[^}]*\}\}/g
const EXPRESSION_MARK = '${{}}'
const CURRENT_BRANCH = 'HEAD'

const pushWords = (command) => command.replace(EXPRESSION, EXPRESSION_MARK).split(/\s+/).slice(2)

const refspecTarget = (refspec) => refspec.split(':').at(-1).replace(/^\+/, '')

const reachesBranch = (refspec, branch) => {
  const target = refspecTarget(refspec)
  if (target.startsWith(TAG_REF)) return false
  if (target.includes(EXPRESSION_MARK) || target === CURRENT_BRANCH) return true
  return target.replace(BRANCH_REF, '') === branch
}

const pushesToBranch = (command, branch) => {
  const words = pushWords(command)
  const refspecs = words.filter((word) => !word.startsWith('-')).slice(1)
  if (!refspecs.length) return !words.includes(TAGS_OPTION)
  return refspecs.some((refspec) => reachesBranch(refspec, branch))
}

const gitPushes = (text, branch) => [...new Set((text.match(GIT_PUSH) ?? []).map((command) => command.trim()))].filter((command) => pushesToBranch(command, branch))

const pushesIn = (text, branch) => [...gitPushes(text, branch), ...PUSH_PATTERNS.filter((pattern) => text.includes(pattern))]

const tokenRisks = (file, branch) => {
  if (file.encoding === 'none') return { path: file.path, noPermissions: false, pushes: [] }
  const text = decode(file.content)
  return { path: file.path, noPermissions: !PERMISSIONS.test(text), pushes: pushesIn(text, branch) }
}

const queueJobs = (file) => {
  if (file.encoding === 'none') return []
  const text = decode(file.content)
  return hasMergeGroupTrigger(text) ? jobNames(text) : []
}

const readWorkflows = (context) => {
  const entries = read(context.gh, `repos/${context.repo}/contents/.github/workflows?ref=${context.branch}`) ?? []
  return entries.filter((entry) => YAML_FILE.test(entry.name)).map((entry) => readFile(context, entry.path))
}

const titleJobPaths = (files) => files.filter(reportsTitleCheck).map((file) => file.path)

const scanWorkflows = (gh, repo, branch) => {
  const context = { gh, repo, branch, visited: new Set() }
  const files = readWorkflows(context)
  const violations = files.flatMap((file) => scanFile(context, file))
  return { violations: [...new Set(violations)], risks: files.map((file) => tokenRisks(file, branch)), titleChecks: files.flatMap(titleChecksIn), titleJobs: titleJobPaths(files), queueJobs: files.flatMap(queueJobs) }
}

const permissionsWarning = (risks) => {
  const paths = risks.filter((risk) => risk.noPermissions).map((risk) => risk.path)
  if (!paths.length) return []
  return [`These workflows have no permissions: block, so a step that pushes, comments, or publishes fails with the read-only token. A step that reads PRs or issues through the API also fails: ${paths.join(', ')}. Add a permissions: block to each.`]
}

const bypassBlocks = (bypassActors, pushers) =>
  bypassActors.length
    ? `These workflows look like they push to the default branch: ${pushers.join(', ')}. The push fails unless it comes from one of the bypass actors of the ${RULESET_NAME} ruleset: ${actorList(bypassActors)}. Make sure that each push comes from a bypass actor, or change the workflow to push to a branch and open a PR.`
    : `These workflows look like they push to the default branch, and the ${RULESET_NAME} ruleset has no bypass, so the push fails: ${pushers.join(', ')}. Change each to push to a branch and open a PR.`

const pushWarning = (risks, { enforcement, bypassActors }) => {
  const pushers = risks.filter((risk) => risk.pushes.length).map((risk) => `${risk.path} (${risk.pushes.join(', ')})`)
  if (!pushers.length || enforcement !== DEFAULT_ENFORCEMENT) return []
  return [bypassBlocks(bypassActors, pushers)]
}

const mergeGroupWarning = (checks, jobs) => {
  const missing = checks.filter((check) => !jobs.includes(check))
  if (!missing.length) return []
  return [`The merge queue waits for each required check, but no workflow with a merge_group trigger has a job with this name: ${missing.join(', ')}. Add the merge_group trigger to the workflow of each check.`]
}

const actionsCheckNames = (checks) => checks.filter((check) => check.appId === GITHUB_ACTIONS_APP_ID).map((check) => check.context)


const withoutBranchRules = (file) =>
  file.path === CONTRIBUTING_GUIDE ? { ...file, content: withoutSection(file.content, BRANCH_RULES) } : file

const REBASE_TEXT = {
  [AUTO_MERGE_WORKFLOW]: [['gh pr merge --auto --squash', 'gh pr merge --auto --rebase']],
  [CONTRIBUTING_GUIDE]: [
    [
      'A squash merge uses the PR title as the commit title. Keep that title when you merge. With a squash merge, the commits on your branch do not need the format.',
      'A rebase merge puts each commit of your branch on the default branch. Give each commit a title in the same format.',
    ],
    ['The repo uses the PR body as the squash commit message, so the link also goes into the history.', 'A rebase merge does not put the PR body in the history. Also put the issue in a commit message.'],
  ],
}

const rebasesOnly = (methods) => methods.includes('rebase') && !methods.includes('squash')

const withRebaseText = (file) => ({ ...file, content: (REBASE_TEXT[file.path] ?? []).reduce((content, [squash, rebase]) => content.replace(squash, rebase), file.content) })

const templateFilesFor = ({ hasRulesets, isPublic, methods }) =>
  readTemplateFiles()
    .filter((file) => hasRulesets || file.path !== AUTO_MERGE_WORKFLOW)
    .filter((file) => isPublic || file.path !== SECURITY_POLICY)
    .map((file) => (hasRulesets ? file : withoutBranchRules(file)))
    .map((file) => (rebasesOnly(methods) ? withRebaseText(file) : file))

const filesToAdd = (gh, repo, branch, { hasRulesets, isPublic, methods }) => {
  const files = templateFilesFor({ hasRulesets, isPublic, methods })
  const existing = new Set(files.filter((file) => read(gh, `repos/${repo}/contents/${file.path}?ref=${branch}`)).map((file) => file.path))
  return missingFiles(files, existing)
}

const isPlanLimit = ({ status, message }) => status === FORBIDDEN && (message ?? '').startsWith(PLAN_LIMIT)

const DEFAULT_PAGE_SIZE = 30

const withLaterPages = (gh, path, rulesets, page = 2) =>
  rulesets.length < DEFAULT_PAGE_SIZE ? rulesets : [...rulesets, ...withLaterPages(gh, path, read(gh, `${path}?page=${page}`) ?? [], page + 1)]

const readRulesets = (gh, repo, isPublic) => {
  const path = `repos/${repo}/rulesets`
  const result = gh('GET', path)
  if (result.ok) return withLaterPages(gh, path, result.data ?? [])
  if (isPlanLimit(result) && !isPublic) return null
  if (result.status === NOT_FOUND) return []
  throw requestError('GET', path, result)
}

const ALL_BRANCHES = ['~DEFAULT_BRANCH', '~ALL']

const GLOB_PARTS = /\*\*|\*|\?|[^*?]+/g
const GLOB_SYNTAX = { '**': '.*', '*': '[^/]*', '?': '[^/]' }
const CHARACTER_CLASS = /[[\]]/

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const globExpression = (pattern) => new RegExp(`^${(pattern.match(GLOB_PARTS) ?? []).map((part) => GLOB_SYNTAX[part] ?? escapeRegExp(part)).join('')}$`)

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

const isOtherActive = (ruleset) => ruleset.name !== RULESET_NAME && ruleset.target === 'branch' && ruleset.enforcement === 'active'

const otherRulesets = (gh, repo, branch, rulesets) =>
  rulesets
    .filter(isOtherActive)
    .filter((ruleset) => targetsBranch(read(gh, `repos/${repo}/rulesets/${ruleset.id}`) ?? {}, branch))
    .map((ruleset) => ruleset.name)

const otherRulesetsLine = (names) =>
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

const readClassicProtection = (gh, repo, branch) => {
  const path = `repos/${repo}/branches/${branch}/protection`
  const result = gh('GET', path)
  if (result.ok) return { checks: classicChecks(result.data), note: null }
  if (result.status === NOT_FOUND) return { checks: [], note: null }
  if (result.status === FORBIDDEN) return { checks: [], note: classicForbiddenNote(branch) }
  throw requestError('GET', path, result)
}

const classicChecksLine = (checks) => `Required by classic branch protection: ${uniqueChecks(checks).map(checkSource).join(', ')}`

const canMergeQueue = ({ isPublic, current }) => isPublic && current.owner?.type === ORGANIZATION

const NOTHING_INSTALLED = { approvals: 0, checks: [], mergeQueue: false, queue: {}, reviews: {}, otherRules: [], bypassActors: [], enforcement: DEFAULT_ENFORCEMENT }

const findBaseline = (rulesets) => rulesets.find((ruleset) => ruleset.name === RULESET_NAME)

const ruleParameters = (rules, type) => rules.find((rule) => rule.type === type)?.parameters

const ruleChecks = (rules) =>
  (ruleParameters(rules, 'required_status_checks')?.required_status_checks ?? []).map(({ context, integration_id }) => ({ context, appId: integration_id }))

const isManagedTitleCheck = ({ context, appId }) => context === TITLE_CHECK && appId === GITHUB_ACTIONS_APP_ID

const unmanagedRules = (rules) =>
  rules.filter((rule) => !MANAGED_RULE_TYPES.includes(rule.type)).map(({ type, parameters }) => (parameters === undefined ? { type } : { type, parameters }))

const bypassActor = ({ actor_id, actor_type, bypass_mode }) => ({ actor_id, actor_type, bypass_mode })

const describeActor = ({ actor_id, actor_type, bypass_mode }) => `${[actor_type, actor_id].filter((part) => part !== null && part !== undefined).join(' ')} (${bypass_mode})`

const actorList = (actors) => actors.map(describeActor).join(', ') || 'none'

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
  }
}

const keptRules = (gh, repo, rulesets, { reset, branch }) => {
  const existing = findBaseline(rulesets)
  return existing && !reset ? installedRules(gh, repo, existing, branch) : NOTHING_INSTALLED
}

const rulesetRequest = (repo, rulesets, rules) => {
  const existing = findBaseline(rulesets)
  const path = existing ? `repos/${repo}/rulesets/${existing.id}` : `repos/${repo}/rulesets`
  return { method: existing ? 'PUT' : 'POST', path, body: rulesetBody(rules) }
}

const writeTree = (gh, repo, body) => {
  const path = `repos/${repo}/git/trees`
  const result = gh('POST', path, body)
  if (result.ok) return result.data
  if (result.status === NOT_FOUND) throw new Error(WORKFLOW_SCOPE)
  throw requestError('POST', path, result)
}

const openPullRequest = (gh, repo, { branch, headSha }, files) => {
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

const RENOVATE_FILES = [
  'renovate.json',
  'renovate.json5',
  '.renovaterc',
  '.renovaterc.json',
  '.renovaterc.json5',
  '.github/renovate.json',
  '.github/renovate.json5',
  '.gitlab/renovate.json',
  '.gitlab/renovate.json5',
]
const PACKAGE_MANIFEST = 'package.json'
const RENOVATE_KEY = 'renovate'

const parseJson = (text) => {
  try {
    return JSON.parse(text)
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    return null
  }
}

const hasRenovateKey = (context) => {
  const manifest = parseJson(readText(context, PACKAGE_MANIFEST) ?? '')
  return isObject(manifest) && Object.hasOwn(manifest, RENOVATE_KEY)
}

const renovateConfig = (context) => {
  const file = RENOVATE_FILES.find((path) => readFile(context, path))
  if (file) return file
  return hasRenovateKey(context) ? `the ${RENOVATE_KEY} key of ${PACKAGE_MANIFEST}` : null
}

const renovateNote = (config) =>
  `The command does not turn on Dependabot security updates, because ${config} configures Renovate. With both tools, each advisory gets two PRs. Dependabot alerts stay on.`

const titleCheckStatus = (gh, repo, branch) => {
  const text = readText({ gh, repo, branch }, TITLE_WORKFLOW)
  if (text === null) return 'missing'
  return jobNames(text).includes(TITLE_CHECK) ? 'required' : 'no-job'
}

const ownTitleNote = (paths) =>
  `${paths.join(', ')} has a job named ${TITLE_CHECK}, so the command does not add ${TITLE_WORKFLOW}.`

const titlePlan = (status, titleJobs, candidates, titleChecks) => {
  if (status !== 'missing' || !titleJobs.length) return { status, candidates, titleChecks, note: null }
  return { status: 'required', candidates: candidates.filter((file) => file.path !== TITLE_WORKFLOW), titleChecks: [], note: ownTitleNote(titleJobs) }
}

const isStale = (pending) => pending.branchExists && !pending.url

const titleCheckNote = (status, pending) => {
  if (status === 'no-job') return `${TITLE_WORKFLOW} has no job named ${TITLE_CHECK}, so the check is not required.`
  if (status === 'missing' && !isStale(pending)) return `The ${TITLE_CHECK} check is not required yet. Merge the baseline PR, then run again.`
  return null
}

const filesLine = (files, pending) => {
  if (!files.length) return 'The repo has every template file.'
  if (pending.url) return `The baseline PR is already open: ${pending.url}`
  if (pending.branchExists) return `The branch ${BRANCH} exists but has no open baseline PR to ${pending.base}, so the command adds no files. Rename the branch ${BRANCH} on GitHub, then run again.`
  return `Add in a PR: ${files.map((file) => file.path).join(', ')}`
}

const stepName = ({ method, path, body }, repo) =>
  path === `repos/${repo}` && body ? `${method} ${path} (${Object.keys(body).join(', ')})` : `${method} ${path}`

const partialError = (error, requests, index, repo) => {
  const names = (list) => list.map((request) => stepName(request, repo)).join(', ') || 'none'
  const steps = `Applied: ${names(requests.slice(0, index))}.\nNot applied: ${names(requests.slice(index))}.`
  return new Error(`${error.message}\nThe command applied only part of the baseline.\n${steps}\nRun the command again to finish.`)
}

const applyRequests = (gh, requests, repo) => {
  requests.forEach((request, index) => {
    try {
      write(gh, request)
    } catch (error) {
      throw partialError(error, requests, index, repo)
    }
  })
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

const isObject = (value) => value !== null && typeof value === 'object'

const containsList = (current, expected) =>
  Array.isArray(current) && current.length === expected.length && expected.every((item) => current.some((entry) => contains(entry, item)))

const contains = (current, expected) => {
  if (Array.isArray(expected)) return containsList(current, expected)
  if (isObject(expected)) return isObject(current) && Object.entries(expected).every(([field, value]) => contains(current[field], value))
  return current === expected
}

const readOptional = (gh, path) => {
  const result = gh('GET', path)
  return result.ok ? result.data : null
}

const readEnabled = (gh, path) => ({ enabled: gh('GET', path).ok })

const readCurrent = (gh, { method, path }, { repo, current }) => {
  if (path === `repos/${repo}`) return current
  if (method === 'POST') return null
  if (path.endsWith(VULNERABILITY_ALERTS)) return readEnabled(gh, path)
  return readOptional(gh, path)
}

const readStates = (gh, { repo, state, requests }) =>
  requests.map((request) => ({ request, current: readCurrent(gh, request, { repo, current: state.current }) }))

const needsWrite = ({ request, current }) => !contains(current, request.body ?? ENABLED)

const describe = (request, { repo, current }) => {
  const { method, path, body } = request
  if (contains(current, body ?? ENABLED)) return `${method} ${path}: no change`
  if (path.endsWith(SECURITY_FIXES)) return `${method} ${path}: enabled: ${current?.enabled ?? UNKNOWN} -> true`
  if (!body) return `${method} ${path}`
  if (method === 'PATCH' && path === `repos/${repo}` && isFlat(body)) return describeSettings(request, current)
  return `${method} ${path} ${JSON.stringify(body)}`
}

const turnsOnSecurityFixes = (described) =>
  described.some(({ request, current }) => request.path.endsWith(SECURITY_FIXES) && !contains(current, ENABLED))

const titleChecksLine = (titleChecks) =>
  `A workflow on the default branch already checks the PR title: ${titleChecks.join(', ')}. With ${TITLE_WORKFLOW}, each PR runs two title checks. Remove the other check, because the command adds ${TITLE_WORKFLOW} again when it is missing.`

const checkSource = ({ context, appId }) => {
  if (appId === undefined) return `${context} from any app`
  if (appId === GITHUB_ACTIONS_APP_ID) return `${context} from GitHub Actions (app ${appId})`
  return `${context} from app ${appId}`
}

const requiredChecksLine = (checks) => `Required checks: ${uniqueChecks(checks).map(checkSource).join(', ')}`

const PROTECTION_SETTINGS = ['dismiss_stale_reviews_on_push', 'require_code_owner_review', 'require_last_push_approval', 'required_review_thread_resolution', 'strict_required_status_checks_policy']

const GITHUB_DEFAULTS = { require_extra_approval_for_unattributed_changes: true }

const isPlainObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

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

const STRICT = 'strict_required_status_checks_policy'

const strictChange = (before, after) => {
  const installed = ruleParameters(before, 'required_status_checks')?.[STRICT]
  const wanted = ruleParameters(after, 'required_status_checks')?.[STRICT]
  return installed === false && wanted === true ? [`required_status_checks.${STRICT} (false -> true)`] : []
}

const enforcementChange = (before, after) => (before !== undefined && before !== after ? [`enforcement (${before} -> ${after})`] : [])

const policyChanges = ({ request, current }) => [...enforcementChange(current.enforcement, request.body.enforcement), ...strictChange(current.rules ?? [], request.body.rules)]

const enforcementLines = (described, repo) =>
  described
    .filter((entry) => isRulesetUpdate(entry, repo) && needsWrite(entry))
    .map(policyChanges)
    .filter((changes) => changes.length)
    .map((changes) => `Changes the ${RULESET_NAME} ruleset: ${changes.join(', ')}`)

const keptPolicyLine = ({ enforcement, bypassActors }) => `Kept from the ${RULESET_NAME} ruleset: enforcement ${enforcement}, bypass actors ${actorList(bypassActors)}`

const mergeMethodsLine = (methods) => `Merge methods of the ${RULESET_NAME} ruleset: ${methods.join(', ')}. They follow the merge settings that --keep keeps.`

const keptLine = (keep, current) => `Kept by --keep: ${keep.map((field) => `${field} (${current[field]})`).join(', ')}`

const reportPlan = (log, described, { repo, state, files, pending, keep, methods, policy, required = [], classic = [], others = [], violations, warnings, titleChecks, notes }) => {
  log(filesLine(files, pending))
  for (const { request, current } of described) log(describe(request, { repo, current }))
  for (const line of removalLines(described, repo)) log(line)
  for (const line of queueChangeLines(described, repo)) log(line)
  for (const line of enforcementLines(described, repo)) log(line)
  if (policy) log(keptPolicyLine(policy))
  if (required.length) log(requiredChecksLine(required))
  if (classic.length) log(classicChecksLine(classic))
  if (keep.length) log(keptLine(keep, state.current))
  if (keepsMergeSetting(keep)) log(mergeMethodsLine(methods))
  if (turnsOnSecurityFixes(described)) log(SECURITY_PR_NOTE)
  if (!state.isPublic) for (const note of PRIVATE_SKIP_NOTES) log(note)
  if (others.length) log(otherRulesetsLine(others))
  if (violations.length) log(`Action permissions not changed because of: ${violations.join(', ')}.`)
  for (const warning of warnings) log(warning)
  if (titleChecks.length) log(titleChecksLine(titleChecks))
  for (const note of notes) log(note)
}

const pendingFor = (gh, repo, branch, files) => (files.length ? existingPullRequest(gh, repo, branch) : NO_BRANCH)

const isAutoMergeWorkflow = (file) => file.path === AUTO_MERGE_WORKFLOW

const autoMergeReason = (allowed, candidates) => {
  if (!allowed) return DEFERRED_AUTO_MERGE
  return candidates.some(isAutoMergeWorkflow) ? LEFT_OUT_WORKFLOW : UNGATED_WORKFLOW
}

const autoMergeNote = ({ gated, allowed, candidates, files, pending }) => {
  if (gated) return null
  const nextStep = files.length && !isStale(pending) ? MERGE_THEN_RERUN : CHECK_THEN_RERUN
  return `${autoMergeReason(allowed, candidates)} ${nextStep}`
}

const queueMethodNote = (installed, methods) => {
  const method = queueMergeMethod(installed, methods)
  if (installed.merge_method === undefined || installed.merge_method === method) return null
  return `The installed merge queue uses the merge method ${installed.merge_method}. The ${RULESET_NAME} ruleset allows only these merge methods: ${methods.join(', ')}. The command sets the merge method to ${method}.`
}

const keepsMergeSetting = (keep) => keep.includes(KEEP_REBASE) || keep.includes(KEEP_SQUASH)

const isRebaseOnly = (current) => current.allow_rebase_merge === true && current.allow_squash_merge !== true

const mergeChanges = (current, keep) =>
  [`${KEEP_REBASE}: true -> false`, keep.includes(KEEP_SQUASH) ? null : `${KEEP_SQUASH}: ${current.allow_squash_merge} -> true`].filter(Boolean).join(', ')

const rebaseStop = (repo, current, keep) =>
  new Error(`${repo} allows rebase merge and does not allow squash merge. The run changes the merge settings: ${mergeChanges(current, keep)}. Each branch commit then no longer lands on the default branch. The command made no change. To keep rebase merge, run again with --keep ${KEEP_REBASE}.`)

const allowedMergeMethods = (repo, current, keep) => {
  if (isRebaseOnly(current) && !keep.includes(KEEP_REBASE)) throw rebaseStop(repo, current, keep)
  const methods = mergeMethods(current, keep)
  if (!methods.length) throw new Error(NO_MERGE_METHOD)
  return methods
}

const plan = (gh, { repo, checks, approvals, mergeQueue, reset, keep }) => {
  const state = repoState(gh, repo)
  const methods = allowedMergeMethods(repo, state.current, keep)
  const rulesets = readRulesets(gh, repo, state.isPublic)
  const templateFiles = filesToAdd(gh, repo, state.branch, { hasRulesets: rulesets !== null, isPublic: state.isPublic, methods })
  const { violations, risks, titleChecks: titleActions, titleJobs, queueJobs: jobs } = scanWorkflows(gh, repo, state.branch)
  const { status: titleCheck, candidates, titleChecks, note: titleNote } = titlePlan(titleCheckStatus(gh, repo, state.branch), titleJobs, templateFiles, titleActions)
  const warnings = permissionsWarning(risks)
  const required = titleCheck === 'required' ? [actionsCheck(TITLE_CHECK), ...checks] : checks
  const renovate = renovateConfig({ gh, repo, branch: state.branch })
  const settings = settingsRequests(repo, { isPublic: state.isPublic, lockActions: !violations.length, keep, securityFixes: renovate === null })
  const renovateNotes = renovate === null ? [] : [renovateNote(renovate)]
  if (rulesets === null) return { repo, state, files: candidates, pending: pendingFor(gh, repo, state.branch, candidates), keep, methods, requests: settings, violations, warnings, titleChecks, notes: [...renovateNotes, titleNote, NO_RULESETS, mergeQueue ? NO_MERGE_QUEUE : null].filter(Boolean) }
  const kept = keptRules(gh, repo, rulesets, { reset, branch: state.branch })
  const policy = findBaseline(rulesets) && !reset ? { enforcement: kept.enforcement, bypassActors: kept.bypassActors } : undefined
  const wantsQueue = mergeQueue || kept.mergeQueue
  const queued = wantsQueue && canMergeQueue(state)
  const rules = { checks: required, kept: kept.checks, approvals: approvals ?? kept.approvals, mergeQueue: queued, queue: kept.queue, reviews: kept.reviews, otherRules: kept.otherRules, scope: kept.scope, mergeMethods: methods, bypassActors: kept.bypassActors, enforcement: kept.enforcement, strict: kept.strict }
  const classic = readClassicProtection(gh, repo, state.branch)
  const gated = kept.checks.length + required.length + classic.checks.length > 0
  const allowed = state.current.allow_auto_merge === true
  const files = !gated && allowed ? candidates.filter((file) => !isAutoMergeWorkflow(file)) : candidates
  const pending = pendingFor(gh, repo, state.branch, files)
  const requests = [...settings, rulesetRequest(repo, rulesets, rules), ...(gated ? [autoMergeRequest(repo)] : [])]
  const others = otherRulesets(gh, repo, state.branch, rulesets)
  const notes = [...renovateNotes, titleNote ?? titleCheckNote(titleCheck, pending), wantsQueue && !queued ? NO_MERGE_QUEUE : null, queued ? queueMethodNote(kept.queue, methods) : null, autoMergeNote({ gated, allowed, candidates, files, pending }), classic.note].filter(Boolean)
  const queueChecks = [...new Set(actionsCheckNames([...kept.checks, ...checks]))]
  const queueWarnings = queued ? mergeGroupWarning(queueChecks, jobs) : []
  return { repo, state, files, pending, keep, methods, requests, policy, required: [...kept.checks, ...required], classic: classic.checks, others, violations, warnings: [...warnings, ...pushWarning(risks, kept), ...queueWarnings], titleChecks, notes }
}

const installedFiles = (context, files) =>
  new Map(files.map((file) => [file.path, readText(context, file.path)]).filter(([, text]) => text !== null))

const reportComparison = (log, results) => {
  for (const [status, label] of COMPARE_GROUPS) {
    const paths = results.filter((result) => result.status === status).map((result) => result.path)
    if (paths.length) log(`${label}: ${paths.join(', ')}`)
  }
  if (results.some((result) => result.status === 'different')) log(DIFFERENT_NOTE)
}

const compareTemplates = (gh, repo, log) => {
  const state = repoState(gh, repo)
  const rulesets = readRulesets(gh, repo, state.isPublic)
  const files = templateFilesFor({ hasRulesets: rulesets !== null, isPublic: state.isPublic, methods: mergeMethods(state.current, [KEEP_REBASE, KEEP_SQUASH]) })
  const context = { gh, repo, branch: state.branch }
  const installed = installedFiles(context, files)
  const titleJobs = installed.has(TITLE_WORKFLOW) ? [] : titleJobPaths(readWorkflows(context))
  reportComparison(log, compareFiles(titleJobs.length ? files.filter((file) => file.path !== TITLE_WORKFLOW) : files, installed))
  if (titleJobs.length) log(ownTitleNote(titleJobs))
}

export function run(argv, { gh, log }) {
  const options = parseArgs(argv)
  if (options.compare) return compareTemplates(gh, options.repo, log)
  const steps = plan(gh, options)
  const described = readStates(gh, steps)
  reportPlan(log, described, steps)
  if (options.dryRun) return
  if (steps.files.length && !steps.pending.branchExists) log(`Opened ${openPullRequest(gh, options.repo, steps.state, steps.files)}`)
  applyRequests(gh, described.filter(needsWrite).map(({ request }) => request), options.repo)
  log(`Applied the baseline to ${options.repo}.`)
}
