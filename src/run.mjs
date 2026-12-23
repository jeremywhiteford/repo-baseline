import { actionsCheck, parseArgs } from './args.mjs'
import { SCOPE_STOP, isStale, lacksWorkflowScope, pendingFor, pullRequestSteps } from './pulls.mjs'
import { isObject, needsWrite, readStates, reportComparison, reportPlan } from './report.mjs'
import { applyRequests, readFile, readOptional, readText, repoState } from './requests.mjs'
import { canMergeQueue, findBaseline, keptRules, namesakeNote, otherRulesets, readClassicProtection, readRulesets, rulesetRequest } from './rulesets.mjs'
import { DEFAULT_ENFORCEMENT, KEEP_ACTIONS, KEEP_REBASE, KEEP_SQUASH, RULESET_NAME, TITLE_CHECK, actionsRequests, autoMergeRequest, mergeMethods, queueMergeMethod, securityRequests, settingsRequests } from './settings.mjs'
import { acceptedPaths, compareFiles, missingFiles, readTemplateFiles, withoutSection } from './template.mjs'
import { TITLE_WORKFLOW, actionsCheckNames, mergeGroupWarning, ownTitleNote, permissionsWarning, pushWarning, readWorkflows, scanWorkflows, titleCheckNote, titleCheckStatus, titleJobPaths, titlePlan } from './workflows.mjs'

const AUTO_MERGE_WORKFLOW = '.github/workflows/dependabot-auto-merge.yml'
const SECURITY_POLICY = 'SECURITY.md'
const CONTRIBUTING_GUIDE = 'CONTRIBUTING.md'
const BRANCH_RULES = '## Branch rules'
const NO_RULESETS = 'The default branch gets no ruleset, because rulesets on a private repo need a paid GitHub plan: GitHub Pro, Team, or Enterprise. The command also leaves out Dependabot auto-merge, because no required check gates the merge. Upgrade the plan of the owner, or make the repo public, then run again.'
const NO_MERGE_QUEUE = 'The ruleset gets no merge queue, so each PR branch must still be up to date. A merge queue needs a public repo that an organization owns.'
const DEFERRED_AUTO_MERGE = 'The command does not turn on auto-merge yet, because the baseline ruleset requires no check.'
const LEFT_OUT_WORKFLOW = `The baseline PR leaves out ${AUTO_MERGE_WORKFLOW}, because the repo already allows auto-merge and the baseline ruleset requires no check. With the workflow, Dependabot PRs merge with no check. A later run with a required check adds the workflow in a new PR.`
const UNGATED_WORKFLOW = `${AUTO_MERGE_WORKFLOW} can merge Dependabot PRs with no required check, because the repo allows auto-merge and no active protection requires a check.`
const UNGATED_STOP = `${UNGATED_WORKFLOW} The command made no change. Require a check, disable auto-merge, or remove the workflow, then run again.`
const MERGE_THEN_RERUN = 'Merge the baseline PR, or give a check with --check, then run again.'
const CHECK_THEN_RERUN = 'Give a check with --check, then run again.'
const actionsOffWarning = (repo) =>
  `GitHub Actions is off on ${repo}, so the workflows in the baseline PR do not run. The command does not require the ${TITLE_CHECK} check and does not lock the actions. Turn on Actions in the repo settings, then run again.`
const NO_MERGE_METHOD = `The kept merge settings leave no merge method. Keep ${KEEP_REBASE} on a repo that allows rebase merge, or remove --keep ${KEEP_SQUASH}, then run again.`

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

const TITLE_SCRIPT = '.github/scripts/check-conventional-title.mjs'

const guideTexts = (context) => acceptedPaths(CONTRIBUTING_GUIDE).map((path) => readText(context, path)).filter((text) => text !== null)

const usesTitleScript = (context) => {
  const guides = guideTexts(context)
  return guides.length === 0 || guides.some((text) => text.includes(TITLE_SCRIPT))
}

const withoutUnusedTitleScript = (context, files) => (usesTitleScript(context) ? files : files.filter((file) => file.path !== TITLE_SCRIPT))

const filesToAdd = (gh, repo, branch, { hasRulesets, isPublic, methods }) => {
  const files = templateFilesFor({ hasRulesets, isPublic, methods })
  const existing = new Set(files.filter((file) => acceptedPaths(file.path).some((path) => readFile({ gh, repo, branch }, path))).map((file) => file.path))
  return missingFiles(files, existing)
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

const isRebaseOnly = (current) => current.allow_rebase_merge === true && current.allow_squash_merge !== true

const mergeChanges = (current, keep) =>
  [`${KEEP_REBASE}: true -> false`, keep.includes(KEEP_SQUASH) ? null : `${KEEP_SQUASH}: ${current.allow_squash_merge} -> true`].filter(Boolean).join(', ')

const rebaseStop = (repo, current, keep) =>
  new Error(`${repo} allows rebase merge and does not allow squash merge. The run changes the merge settings: ${mergeChanges(current, keep)}. Each branch commit then no longer lands on the default branch. The command made no change. To keep the repo rebase-only, run again with --keep ${KEEP_REBASE} --keep ${KEEP_SQUASH}. With --keep ${KEEP_REBASE} alone, the run also turns on squash merge.`)

const allowedMergeMethods = (repo, current, keep) => {
  if (isRebaseOnly(current) && !keep.includes(KEEP_REBASE)) throw rebaseStop(repo, current, keep)
  const methods = mergeMethods(current, keep)
  if (!methods.length) throw new Error(NO_MERGE_METHOD)
  return methods
}

const CONFIRM_ANSWERS = ['y', 'yes']
const NO_CHANGE_MADE = 'The command made no change.'
const DRY_RUN_END = 'Dry run: the command made no change.'

const noTerminalStop = (repo) =>
  new Error(`The plan changes ${repo}, but stdin is not a terminal, so the command cannot ask before it writes. ${NO_CHANGE_MADE} To apply the plan, run again with --yes.`)

const isConfirmed = (answer) => CONFIRM_ANSWERS.includes(String(answer ?? '').trim().toLowerCase())

const changeCount = (count) => (count === 1 ? '1 change' : `${count} changes`)

const confirm = ({ repo, yes }, count, { interactive, ask }) => {
  if (yes) return
  if (!interactive) throw noTerminalStop(repo)
  if (!isConfirmed(ask(`Apply ${count === 1 ? 'this' : 'these'} ${changeCount(count)} to ${repo}? [y/N]`))) throw new Error(NO_CHANGE_MADE)
}

const noChangeLine = (repo, files) =>
  files.length ? `The command has no other change to send to ${repo}. ${NO_CHANGE_MADE}` : `${repo} already matches the baseline. ${NO_CHANGE_MADE}`

const POLICY_REASON = 'because an organization or enterprise policy controls the Actions permissions'

const lockWrites = (count) => (count === 1 ? '1 action lock write' : `${count} action lock writes`)

const appliedLine = (repo, changes, skipped) =>
  skipped ? `Applied ${changes - skipped} of ${changeCount(changes)} to ${repo}. The command skipped the ${lockWrites(skipped)}, ${POLICY_REASON}.` : `Applied ${changeCount(changes)} to ${repo}.`

const archivedStop = (repo) => new Error(`${repo} is archived, and GitHub refuses each change to an archived repo. The command made no change. Unarchive the repo in its settings, then run again.`)

const readBasics = (gh, { repo, checks, keep }) => {
  const state = repoState(gh, repo)
  if (state.archived) throw archivedStop(repo)
  const methods = allowedMergeMethods(repo, state.current, keep)
  const rulesets = readRulesets(gh, repo, state.isPublic)
  const templateFiles = filesToAdd(gh, repo, state.branch, { hasRulesets: rulesets !== null, isPublic: state.isPublic, methods })
  const scan = scanWorkflows(gh, repo, state.branch)
  const actionsOn = readOptional(gh, `repos/${repo}/actions/permissions`)?.enabled !== false
  const plan = titlePlan(titleCheckStatus(gh, repo, state.branch), scan.titleJobs, templateFiles, scan.titleChecks)
  const title = plan.skipsWorkflow ? { ...plan, candidates: withoutUnusedTitleScript({ gh, repo, branch: state.branch }, plan.candidates) } : plan
  const required = actionsOn && title.status === 'required' ? [actionsCheck(TITLE_CHECK), ...checks] : checks
  const renovate = renovateConfig({ gh, repo, branch: state.branch })
  const settings = settingsRequests(repo, { keep, securityFixes: renovate === null })
  const actions = actionsRequests(repo, { lockActions: actionsOn && !scan.violations.length && !keep.includes(KEEP_ACTIONS) })
  const security = securityRequests(repo, { isPublic: state.isPublic })
  const renovateNotes = renovate === null ? [] : [renovateNote(renovate)]
  const actionsWarnings = actionsOn ? [] : [actionsOffWarning(repo)]
  return { state, methods, rulesets, scan, title, required, settings, actions, security, renovateNotes, actionsOn, actionsWarnings }
}

const planWithoutRulesets = (gh, { repo, keep, mergeQueue }, { state, methods, scan, title, settings, actions, security, renovateNotes, actionsWarnings }) => ({
  repo,
  state,
  files: title.candidates,
  pending: pendingFor(gh, repo, state.branch, title.candidates),
  keep,
  methods,
  requests: [...settings, ...actions, ...security],
  violations: scan.violations,
  warnings: [...actionsWarnings, ...permissionsWarning(scan.risks)],
  titleChecks: title.titleChecks,
  notes: [...renovateNotes, title.note, NO_RULESETS, mergeQueue ? NO_MERGE_QUEUE : null].filter(Boolean),
})

const queuePlan = (state, kept, mergeQueue) => {
  const wanted = mergeQueue || kept.mergeQueue
  return { wanted, queued: wanted && canMergeQueue(state, kept.mergeQueue) }
}

const PUSH_REVIEWS = { dismiss_stale_reviews_on_push: true, require_last_push_approval: true }

const reviewsFor = (kept, { approvals, installed }) => (!installed && approvals > 0 ? PUSH_REVIEWS : kept.reviews)

const rulesFor = (kept, { required, approvals, queued, methods, installed, strictChecks }) => ({ checks: required, kept: kept.checks, approvals: approvals ?? kept.approvals, mergeQueue: queued, queue: kept.queue, reviews: reviewsFor(kept, { approvals, installed }), otherRules: kept.otherRules, scope: kept.scope, mergeMethods: methods, bypassActors: kept.bypassActors, enforcement: kept.enforcement, strict: strictChecks || kept.strict, skipOnCreate: kept.skipOnCreate })

const autoMergePlan = (state, { kept, required, classic, candidates }) => {
  const baselineGated = kept.enforcement === DEFAULT_ENFORCEMENT && kept.checks.length + required.length > 0
  const gated = baselineGated || classic.checks.length > 0
  const allowed = state.current.allow_auto_merge === true
  const hasInstalledWorkflow = !candidates.some(isAutoMergeWorkflow)
  return { gated, allowed, unsafe: !gated && allowed && hasInstalledWorkflow, files: gated ? candidates : candidates.filter((file) => !isAutoMergeWorkflow(file)) }
}

const STRICT_QUEUE_NOTE = 'The merge queue tests each PR on the latest default branch, so --strict-checks changes nothing.'
const STRICT_NO_CHECK_NOTE = '--strict-checks needs a required check. Give it again on the run after the baseline PR merges.'

const strictNote = ({ strictChecks, queued, checkCount }) => {
  if (!strictChecks) return null
  if (queued) return STRICT_QUEUE_NOTE
  return checkCount === 0 ? STRICT_NO_CHECK_NOTE : null
}

const planNotes = ({ renovateNotes, title, methods, rulesets, actionsOn }, { kept, queue, merge, pending, classic, strictChecks, required }) =>
  [
    ...renovateNotes,
    actionsOn ? (title.note ?? titleCheckNote(title.status, pending)) : null,
    queue.wanted && !queue.queued ? NO_MERGE_QUEUE : null,
    queue.queued ? queueMethodNote(kept.queue, methods) : null,
    strictNote({ strictChecks, queued: queue.queued, checkCount: kept.checks.length + required.length }),
    actionsOn ? autoMergeNote({ gated: merge.gated, allowed: merge.allowed, candidates: title.candidates, files: merge.files, pending }) : null,
    classic.note,
    namesakeNote(rulesets),
  ].filter(Boolean)

const planWarnings = ({ risks, queueJobs }, { kept, queued, checks, actionsWarnings }) => {
  const queueChecks = [...new Set(actionsCheckNames([...kept.checks, ...checks]))]
  return [...actionsWarnings, ...permissionsWarning(risks), ...pushWarning(risks, kept), ...(queued ? mergeGroupWarning(queueChecks, queueJobs) : [])]
}

const planWithRulesets = (gh, { repo, checks, approvals, mergeQueue, reset, keep, strictChecks }, basics) => {
  const { state, methods, rulesets, scan, title, required, settings, actions, security } = basics
  const kept = keptRules(gh, repo, rulesets, { reset, branch: state.branch })
  const installed = Boolean(findBaseline(rulesets)) && !reset
  const policy = installed ? { enforcement: kept.enforcement, bypassActors: kept.bypassActors } : undefined
  const queue = queuePlan(state, kept, mergeQueue)
  const rules = rulesFor(kept, { required, approvals, queued: queue.queued, methods, installed, strictChecks })
  const classic = readClassicProtection(gh, repo, state.branch)
  const merge = autoMergePlan(state, { kept, required, classic, candidates: title.candidates })
  const pending = pendingFor(gh, repo, state.branch, merge.files)
  const requests = [...settings, rulesetRequest(repo, rulesets, rules), ...actions, ...(merge.gated ? [autoMergeRequest(repo)] : []), ...security]
  const others = otherRulesets(gh, repo, state.branch, rulesets)
  const notes = planNotes(basics, { kept, queue, merge, pending, classic, strictChecks, required })
  const warnings = planWarnings(scan, { kept, queued: queue.queued, checks, actionsWarnings: basics.actionsWarnings })
  return { repo, state, files: merge.files, pending, keep, methods, requests, policy, merge, required: [...kept.checks, ...required], classic: classic.checks, others, violations: scan.violations, warnings, titleChecks: title.titleChecks, notes }
}

const plan = (gh, options) => {
  const basics = readBasics(gh, options)
  const steps = basics.rulesets === null ? planWithoutRulesets(gh, options, basics) : planWithRulesets(gh, options, basics)
  return { ...steps, missingScope: lacksWorkflowScope(gh, steps) }
}

const installedFiles = (context, files) =>
  new Map(files.map((file) => [file.path, readText(context, file.path)]).filter(([, text]) => text !== null))

const compareTemplates = (gh, repo, log) => {
  const state = repoState(gh, repo)
  const rulesets = readRulesets(gh, repo, state.isPublic)
  const files = templateFilesFor({ hasRulesets: rulesets !== null, isPublic: state.isPublic, methods: mergeMethods(state.current, [KEEP_REBASE, KEEP_SQUASH]) })
  const context = { gh, repo, branch: state.branch }
  const installed = installedFiles(context, files)
  const titleJobs = installed.has(TITLE_WORKFLOW) ? [] : titleJobPaths(readWorkflows(context))
  const expected = titleJobs.length ? withoutUnusedTitleScript(context, files.filter((file) => file.path !== TITLE_WORKFLOW)) : files
  reportComparison(log, compareFiles(expected, installed))
  if (titleJobs.length) log(ownTitleNote(titleJobs))
}

export function run(argv, { gh, log, interactive = false, ask }) {
  const options = parseArgs(argv)
  if (options.compare) return compareTemplates(gh, options.repo, log)
  const steps = plan(gh, options)
  const described = readStates(gh, steps)
  reportPlan(log, described, steps, { verbose: options.verbose })
  if (!options.verbose) log('')
  if (options.dryRun) return log(DRY_RUN_END)
  if (steps.merge?.unsafe) throw new Error(UNGATED_STOP)
  if (steps.missingScope) throw new Error(SCOPE_STOP)
  const firstSteps = pullRequestSteps(gh, options.repo, steps, log)
  const writes = described.filter(needsWrite).map(({ request }) => request)
  const changes = writes.length + (firstSteps.length ? 1 : 0)
  if (!changes) return log(noChangeLine(options.repo, steps.files))
  confirm(options, changes, { interactive, ask })
  const { skipped } = applyRequests(gh, writes, { repo: options.repo, log, firstSteps })
  log(appliedLine(options.repo, changes, skipped))
}
