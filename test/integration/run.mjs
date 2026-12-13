#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomBytes } from 'node:crypto'

import { gh } from '../../src/gh.mjs'
import { installShim } from './gh-shim.mjs'
import { TARGET_PREFIX, checkTargetName, redact, requireToken, summaryLine, unexpectedWrites, verifyTarget } from './guard.mjs'
import { readRequestLog } from './request-log.mjs'
import { SCENARIOS, runScenario } from './scenarios.mjs'

const USAGE = `Usage: node test/integration/run.mjs --owner <owner> --scenario <${Object.keys(SCENARIOS).join('|')}|all>... [--keep-repos]`
const ALL = 'all'
const CLI = new URL('../../bin/repo-baseline.mjs', import.meta.url).pathname
const YES = '--yes'
const ROOT = new URL('../../', import.meta.url).pathname
const ORGANIZATION = 'Organization'
const BRANCH_ATTEMPTS = 10
const BRANCH_WAIT_MS = 2000
const TARGET_DESCRIPTION = 'Disposable target for the repo-baseline integration tests. Safe to delete.'

const usageError = (reason) => new Error(`${reason}\n${USAGE}`)

const scenarioNames = (value) => {
  if (value === ALL) return Object.keys(SCENARIOS)
  if (!(value in SCENARIOS)) throw usageError(`Unknown scenario: ${value}`)
  return [value]
}

export function parseArgs(argv, env) {
  const options = { owner: env.GITHUB_REPOSITORY_OWNER, scenarios: [], keepRepos: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--keep-repos') options.keepRepos = true
    else if (arg === '--owner') {
      options.owner = argv[index + 1]
      index += 1
    } else if (arg === '--scenario') {
      options.scenarios.push(...scenarioNames(argv[index + 1]))
      index += 1
    } else throw usageError(`Unknown option: ${arg}`)
  }
  if (!options.owner) throw usageError('Give the owner of the test repos with --owner.')
  if (!options.scenarios.length) throw usageError('Give at least one scenario with --scenario.')
  return { ...options, scenarios: [...new Set(options.scenarios)] }
}

const api = (method, path, body, action) => {
  const result = gh(method, path, body)
  if (!result.ok) throw new Error(`${action} failed with HTTP ${result.status}: ${result.message}`)
  return result.data
}

const commandOutput = (command, args) => spawnSync(command, args, { encoding: 'utf8' }).stdout?.trim()

const revisionOf = (env) => env.GITHUB_SHA ?? commandOutput('git', ['-C', ROOT, 'rev-parse', 'HEAD']) ?? 'unknown'

const runIdOf = (env) => (env.GITHUB_RUN_ID ? `${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT ?? '1'}` : `local-${randomBytes(4).toString('hex')}`)

const targetFor = (owner, scenario, runId) => `${owner}/${TARGET_PREFIX}${scenario}-${runId}`

const createPath = (owner) => {
  const account = api('GET', `users/${owner}`, undefined, 'Read the owner')
  if (account.type === ORGANIZATION) return `orgs/${owner}/repos`
  const login = api('GET', 'user', undefined, 'Read the token account').login
  if (login.toLowerCase() !== owner.toLowerCase()) throw new Error(`The token belongs to ${login}, not to ${owner}. Give a token of ${owner}.`)
  return 'user/repos'
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

const waitForBranch = (repo, branch) => {
  for (let attempt = 0; attempt < BRANCH_ATTEMPTS; attempt += 1) {
    if (gh('GET', `repos/${repo}/git/ref/heads/${branch}`).ok) return
    sleep(BRANCH_WAIT_MS)
  }
  throw new Error(`The default branch of ${repo} did not appear`)
}

const createTarget = (repo, owner) => {
  checkTargetName(repo, owner)
  const name = repo.split('/')[1]
  api('POST', createPath(owner), { name, description: TARGET_DESCRIPTION, private: false, auto_init: true }, 'Create the target')
}

const prepareTarget = (repo, owner) => {
  const info = verifyTarget(gh, repo, owner)
  waitForBranch(repo, info.default_branch)
}

const cliRunner = (repo, realGh) => {
  const dir = mkdtempSync(join(tmpdir(), 'repo-baseline-integration-'))
  installShim(dir)
  let count = 0
  const cli = (args, { inject } = {}) => {
    count += 1
    const invocation = `CLI run ${count} (${[repo, ...args].join(' ')})`
    const log = join(dir, `requests-${randomBytes(4).toString('hex')}.jsonl`)
    const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, REAL_PATH: process.env.PATH, REAL_GH: realGh, REQUEST_LOG: log, INJECT_FAILURE: inject ?? '', TARGET_REPO: repo }
    const result = spawnSync(process.execPath, [CLI, repo, ...args, YES], { encoding: 'utf8', env })
    const requests = readRequestLog({ log, invocation, repo, status: result.status, stderr: result.stderr ?? '' })
    const unexpected = unexpectedWrites(requests, repo)
    if (unexpected.length) throw new Error(`The CLI sent unexpected writes: ${unexpected.join(', ')}`)
    return { status: result.status, stdout: result.stdout, stderr: result.stderr, requests }
  }
  return { cli, remove: () => rmSync(dir, { recursive: true, force: true }) }
}

const deleteTarget = (repo, owner) => {
  verifyTarget(gh, repo, owner)
  api('DELETE', `repos/${repo}`, undefined, 'Delete the target')
}

const outcomeOf = (error) => {
  if (!error) return { outcome: 'passed' }
  return { outcome: error.skipped ? 'skipped' : 'failed', reason: error.message }
}

const attempt = (work) => {
  try {
    work()
    return null
  } catch (error) {
    return error
  }
}

const runOne = (scenario, { owner, runId, realGh }) => {
  const repo = targetFor(owner, scenario, runId)
  const notCreated = attempt(() => createTarget(repo, owner))
  if (notCreated) return { scenario, repo, created: false, ...outcomeOf(notCreated) }
  const runner = cliRunner(repo, realGh)
  const error = attempt(() => {
    prepareTarget(repo, owner)
    runScenario(scenario, { gh, api, repo, cli: runner.cli, sleep, now: Date.now })
  })
  runner.remove()
  return { scenario, repo, created: true, ...outcomeOf(error) }
}

const cleanUp = (result, { owner, keepRepos }, log) => {
  if (!result.created) return
  if (result.outcome === 'failed' || keepRepos) return log(`Kept ${result.repo}. Delete it with: gh repo delete ${result.repo} --yes`)
  const error = attempt(() => deleteTarget(result.repo, owner))
  if (error) log(`Cannot delete ${result.repo}: ${error.message}. Delete it with: gh repo delete ${result.repo} --yes`)
}

const writeSummary = (lines, env) => {
  if (!env.GITHUB_STEP_SUMMARY) return
  appendFileSync(env.GITHUB_STEP_SUMMARY, `## Integration scenarios\n\n\`\`\`\n${lines.join('\n')}\n\`\`\`\n`)
}

const realGhPath = () => {
  const path = commandOutput('sh', ['-c', 'command -v gh'])
  if (!path) throw new Error('Cannot find gh. Install the GitHub CLI, then run again.')
  return path
}

export function main(argv, env, log) {
  const token = requireToken(env)
  const options = parseArgs(argv, env)
  process.env.GH_TOKEN = token
  const context = { ...options, runId: runIdOf(env), realGh: realGhPath() }
  const revision = revisionOf(env)
  const results = options.scenarios.map((scenario) => runOne(scenario, context))
  const secure = (line) => log(redact(line, [token]))
  results.forEach((result) => cleanUp(result, options, secure))
  const lines = results.map((result) => summaryLine({ revision, ...result }, [token]))
  lines.forEach(log)
  writeSummary(lines, env)
  return results.some((result) => result.outcome === 'failed') ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main(process.argv.slice(2), process.env, (line) => console.log(line))
  } catch (error) {
    console.error(redact(error.message, [process.env.REPO_BASELINE_INTEGRATION_TOKEN].filter(Boolean)))
    process.exitCode = 1
  }
}
