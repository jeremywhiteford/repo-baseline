const COMPLETED = 'completed'
const SUCCESS = 'success'
const MS_PER_SECOND = 1000

const checkRunsPath = (repo, sha) => `repos/${repo}/commits/${sha}/check-runs?per_page=100`

const newestRun = (runs, name) => runs.filter((run) => run.name === name).reduce((newest, run) => (!newest || run.id > newest.id ? run : newest), null)

const latestRuns = (api, repo, sha, names) => {
  const runs = (api('GET', checkRunsPath(repo, sha), undefined, 'Read the check runs')?.check_runs ?? []).filter((run) => run.head_sha === sha)
  return names.map((name) => newestRun(runs, name) ?? { name, status: 'not started' })
}

const stateOf = (run) => (run.conclusion ? `${run.status}/${run.conclusion}` : run.status)

const runLine = (run) => `- ${run.name}: ${stateOf(run)}${run.html_url ? ` ${run.html_url}` : ''}`

const report = (runs) => runs.map(runLine).join('\n')

export function waitForChecks({ api, repo, sha, names, timeoutMs, intervalMs, sleep, now }) {
  const deadline = now() + timeoutMs
  for (;;) {
    const runs = latestRuns(api, repo, sha, names)
    if (runs.every((run) => run.status === COMPLETED)) return runs
    if (now() >= deadline) throw new Error(`The checks on ${sha} in ${repo} did not complete in ${timeoutMs / MS_PER_SECOND} seconds:\n${report(runs)}`)
    sleep(intervalMs)
  }
}

export function expectChecksPass(runs, sha) {
  if (runs.every((run) => run.conclusion === SUCCESS)) return
  throw new Error(`The checks on ${sha} did not pass:\n${report(runs)}`)
}

const mergePath = (repo, number) => `repos/${repo}/pulls/${number}/merge`

const mergeBody = (sha) => ({ merge_method: 'squash', sha })

export function squashMerge({ gh, repo }, number, sha) {
  const result = gh('PUT', mergePath(repo, number), mergeBody(sha))
  if (!result.ok) throw new Error(`Squash merge of PR #${number} at ${sha} failed with HTTP ${result.status}: ${result.message}`)
  return result.data.sha
}

const RULE_REFUSAL = 405
const FAILURE = 'failure'
const REASON_LIMIT = 300
const REQUIRED_CHECK = /required status check/i
const QUOTED_NAME = /"([^"]+)"/g

const sanitize = (message) => String(message ?? '').replace(/\s+/g, ' ').trim().slice(0, REASON_LIMIT)

const refusalOf = (result) => `HTTP ${result.status}: ${sanitize(result.message)}`

const namesCheck = (message, check) => {
  const names = [...String(message).matchAll(QUOTED_NAME)].map((match) => match[1])
  return REQUIRED_CHECK.test(message) && (!names.length || names.includes(check))
}

const refusalProblem = (result, check) => {
  if (result.status !== RULE_REFUSAL) return 'GitHub refused the merge for an unrelated reason'
  if (!namesCheck(result.message, check)) return `The test cannot attribute the refusal to the ${check} check`
  return null
}

const pullProblem = (pull, number, sha) => {
  if (pull.state !== 'open') return `PR #${number} is ${pull.state} after the refused merge`
  if (pull.head?.sha !== sha) return `The head of PR #${number} is ${pull.head?.sha}, not ${sha}`
  return null
}

const checkProblem = (run, sha) => (run.status === COMPLETED && run.conclusion === FAILURE ? null : `The required check did not fail on ${sha}:\n${report([run])}`)

export function expectMergeBlocked({ gh, api, repo }, number, sha, check) {
  const result = gh('PUT', mergePath(repo, number), mergeBody(sha))
  if (result.ok) throw new Error(`GitHub merged PR #${number} with a failed required check at ${sha}`)
  const refusal = refusalOf(result)
  const fail = (problem) => {
    throw new Error(`${problem}. Merge of PR #${number} at ${sha} refused with ${refusal}`)
  }
  const refused = refusalProblem(result, check)
  if (refused) fail(refused)
  const pull = api('GET', `repos/${repo}/pulls/${number}`, undefined, 'Read the PR after the refused merge')
  if (pull.merged) throw new Error(`GitHub merged PR #${number} with a failed required check at ${sha}`)
  const moved = pullProblem(pull, number, sha)
  if (moved) fail(moved)
  const failed = checkProblem(latestRuns(api, repo, sha, [check])[0], sha)
  if (failed) fail(failed)
  return refusal
}
