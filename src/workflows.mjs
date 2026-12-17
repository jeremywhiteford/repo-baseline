import { actionReferences, actionViolations, describeViolation } from './actions.mjs'
import { hasMergeGroupTrigger, hasPullRequestTrigger, jobNames } from './jobs.mjs'
import { isStale } from './pulls.mjs'
import { contentsPath, decode, read, readFile, readText } from './requests.mjs'
import { actorList } from './rulesets.mjs'
import { DEFAULT_ENFORCEMENT, GITHUB_ACTIONS_APP_ID, RULESET_NAME, TITLE_CHECK } from './settings.mjs'

export const TITLE_WORKFLOW = '.github/workflows/conventional-commits.yml'
const TITLE_CHECK_ACTIONS = ['amannn/action-semantic-pull-request', 'deepakputhraya/action-pr-title']
const YAML_FILE = /\.ya?ml$/

const isLocalAction = (reference) => reference.startsWith('./') && !YAML_FILE.test(reference)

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

const actionFile = (folder, name) => (folder ? `${folder}/${name}` : name)

const scanLocalAction = (context, reference) => {
  const folder = reference.slice(2).replace(/\/$/, '')
  if (context.visited.has(folder)) return []
  context.visited.add(folder)
  const file = readFile(context, actionFile(folder, 'action.yml')) ?? readFile(context, actionFile(folder, 'action.yaml'))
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

export const readWorkflows = (context) => {
  const entries = read(context.gh, contentsPath(context.repo, '.github/workflows', context.branch)) ?? []
  return entries.filter((entry) => YAML_FILE.test(entry.name)).map((entry) => readFile(context, entry.path))
}

export const titleJobPaths = (files) => files.filter(reportsTitleCheck).map((file) => file.path)

export const scanWorkflows = (gh, repo, branch) => {
  const context = { gh, repo, branch, visited: new Set() }
  const files = readWorkflows(context)
  const violations = files.flatMap((file) => scanFile(context, file))
  return { violations: [...new Set(violations)], risks: files.map((file) => tokenRisks(file, branch)), titleChecks: files.flatMap(titleChecksIn), titleJobs: titleJobPaths(files), queueJobs: files.flatMap(queueJobs) }
}

export const permissionsWarning = (risks) => {
  const paths = risks.filter((risk) => risk.noPermissions).map((risk) => risk.path)
  if (!paths.length) return []
  return [`These workflows have no permissions: block, so a step that pushes, comments, or publishes fails with the read-only token. A step that reads PRs or issues through the API also fails: ${paths.join(', ')}. Add a permissions: block to each.`]
}

const bypassBlocks = (bypassActors, pushers) =>
  bypassActors.length
    ? `These workflows look like they push to the default branch: ${pushers.join(', ')}. The push fails unless it comes from one of the bypass actors of the ${RULESET_NAME} ruleset: ${actorList(bypassActors)}. Make sure that each push comes from a bypass actor, or change the workflow to push to a branch and open a PR.`
    : `These workflows look like they push to the default branch, and the ${RULESET_NAME} ruleset has no bypass, so the push fails: ${pushers.join(', ')}. Change each to push to a branch and open a PR.`

export const pushWarning = (risks, { enforcement, bypassActors }) => {
  const pushers = risks.filter((risk) => risk.pushes.length).map((risk) => `${risk.path} (${risk.pushes.join(', ')})`)
  if (!pushers.length || enforcement !== DEFAULT_ENFORCEMENT) return []
  return [bypassBlocks(bypassActors, pushers)]
}

const MATRIX_SUFFIX = /^ \(.+\)$/

const reportsCheck = (job, check) => check === job || (check.startsWith(job) && MATRIX_SUFFIX.test(check.slice(job.length)))

export const mergeGroupWarning = (checks, jobs) => {
  const missing = checks.filter((check) => !jobs.some((job) => reportsCheck(job, check)))
  if (!missing.length) return []
  return [`The merge queue waits for each required check, but no workflow with a merge_group trigger has a job with this name: ${missing.join(', ')}. Add the merge_group trigger to the workflow of each check.`]
}

export const actionsCheckNames = (checks) => checks.filter((check) => check.appId === GITHUB_ACTIONS_APP_ID).map((check) => check.context)


export const titleCheckStatus = (gh, repo, branch) => {
  const text = readText({ gh, repo, branch }, TITLE_WORKFLOW)
  if (text === null) return 'missing'
  return jobNames(text).includes(TITLE_CHECK) ? 'required' : 'no-job'
}

export const ownTitleNote = (paths) =>
  `${paths.join(', ')} has a job named ${TITLE_CHECK}, so the command does not add ${TITLE_WORKFLOW}.`

export const titlePlan = (status, titleJobs, candidates, titleChecks) => {
  if (status !== 'missing' || !titleJobs.length) return { status, candidates, titleChecks, note: null, skipsWorkflow: false }
  return { status: 'required', candidates: candidates.filter((file) => file.path !== TITLE_WORKFLOW), titleChecks: [], note: ownTitleNote(titleJobs), skipsWorkflow: true }
}

export const titleCheckNote = (status, pending) => {
  if (status === 'no-job') return `${TITLE_WORKFLOW} has no job named ${TITLE_CHECK}, so the check is not required.`
  if (status === 'missing' && !isStale(pending)) return `The ${TITLE_CHECK} check is not required yet. Merge the baseline PR, then run again.`
  return null
}
