import { GITHUB_ACTIONS_APP_ID, KEEPABLE_SETTINGS } from './settings.mjs'

export const USAGE = `Usage: repo-baseline <owner/repo> [--check <name>]... [--app-check <app-id>:<name>]... [--approvals <n>] [--merge-queue] [--keep ${KEEPABLE_SETTINGS.join('|')}]... [--reset] [--strict-checks] [--dry-run] [--verbose] [--yes] [--compare]\n       repo-baseline --help | -h | --version`

const OPTION_LINES = [
  ['--check <name>', 'Require a GitHub Actions check. Give the job name that a PR shows.'],
  ['--app-check <app-id>:<name>', 'Require a check that the GitHub App with this ID reports.'],
  ['--approvals <n>', 'Set the number of approvals that a PR needs, from 0 to 10.'],
  ['--merge-queue', 'Add a merge queue to the ruleset of a public organization repo.'],
  ['--keep <setting>', 'Do not change this setting. Give actions to skip the action lock.'],
  ['--reset', 'Make the baseline ruleset from the options of this run only.'],
  ['--strict-checks', 'Require a PR branch to be up to date before a merge.'],
  ['--dry-run', 'Show the plan, then stop. Send no write.'],
  ['--verbose', 'Show each request of the plan, also the requests with no change.'],
  ['--yes', 'Apply the plan with no question. Use it in a script or in CI.'],
  ['--compare', 'Compare the template files of the repo with the templates. Send no write.'],
  ['--help, -h', 'Show this help.'],
  ['--version', 'Show the version.'],
]
const OPTION_WIDTH = Math.max(...OPTION_LINES.map(([option]) => option.length)) + 2
const README_OPTIONS = 'https://github.com/jeremywhiteford/repo-baseline#options'

export const HELP = [
  USAGE,
  '',
  'A run without --dry-run writes to the repo, but only after it shows the plan and you answer yes.',
  '',
  'Options:',
  ...OPTION_LINES.map(([option, text]) => `  ${option.padEnd(OPTION_WIDTH)}${text}`),
  '',
  `Each option in full: ${README_OPTIONS}`,
].join('\n')

const REPO_NAME = /^[\w.-]+\/[\w.-]+$/
const APPROVALS = /^(\d|10)$/
const APP_CHECK = /^([1-9]\d*):(.+)$/
const COMPARE_CONFLICT = '--compare changes nothing, so it takes no --check, --app-check, --approvals, --merge-queue, --keep, --reset, or --strict-checks.'
const usageError = (reason) => new Error(`${reason}\n${USAGE}`)

export const actionsCheck = (context) => ({ context, appId: GITHUB_ACTIONS_APP_ID })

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

const changesRepo = ({ checks, approvals, mergeQueue, reset, keep, strictChecks }) =>
  checks.length > 0 || approvals !== undefined || mergeQueue || reset || keep.length > 0 || strictChecks

export function parseArgs(argv) {
  const options = { repo: undefined, checks: [], dryRun: false, approvals: undefined, mergeQueue: false, reset: false, keep: [], compare: false, yes: false, verbose: false, strictChecks: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--compare') options.compare = true
    else if (arg === '--merge-queue') options.mergeQueue = true
    else if (arg === '--reset') options.reset = true
    else if (arg === '--yes') options.yes = true
    else if (arg === '--verbose') options.verbose = true
    else if (arg === '--strict-checks') options.strictChecks = true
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
    } else if (arg.startsWith('-')) throw usageError(`Unknown option: ${arg}`)
    else if (options.repo) throw usageError('Give only one repo.')
    else options.repo = arg
  }
  if (!REPO_NAME.test(options.repo ?? '')) throw usageError('Give the repo as owner/repo.')
  if (options.compare && changesRepo(options)) throw usageError(COMPARE_CONFLICT)
  return options
}
