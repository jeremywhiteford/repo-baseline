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

export function expectMergeBlocked({ gh, api, repo }, number, sha) {
  const result = gh('PUT', mergePath(repo, number), mergeBody(sha))
  const pull = api('GET', `repos/${repo}/pulls/${number}`, undefined, 'Read the PR after the refused merge')
  if (result.ok || pull.merged) throw new Error(`GitHub merged PR #${number} with a failed required check at ${sha}`)
  const reason = `HTTP ${result.status}: ${result.message}`
  const policyRejection = [405, 422].includes(result.status) &&
    /repository rule violations|required status check|required check/i.test(result.message ?? '')
  if (!policyRejection || pull.state !== 'open' || pull.head?.sha !== sha) {
    throw new Error(`Cannot verify that a required check blocked PR #${number} at ${sha}: ${reason}`)
  }
  return reason
}
