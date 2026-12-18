import assert from 'node:assert/strict'
import { test } from 'node:test'

import { SCENARIOS } from './integration/scenarios.mjs'

const REPO = 'octo/repo-baseline-test-rerun-local-1a2b3c4d'
const PLAN_CHANGE = `Changes:\n  PUT repos/${REPO}/private-vulnerability-reporting`
const PLAN_NO_CHANGE = `No change:\n  PATCH repos/${REPO}`

const rerunContext = ({ previews, secondWrites = [] }) => {
  let time = 0
  let realRuns = 0
  let dryRuns = 0
  const calls = []
  const cli = (args) => {
    if (args.includes('--dry-run')) {
      dryRuns += 1
      calls.push('dry run')
      return { status: 0, stdout: previews[Math.min(dryRuns, previews.length) - 1], stderr: '', requests: [] }
    }
    realRuns += 1
    calls.push('real run')
    return { status: 0, stdout: '', stderr: '', requests: realRuns === 1 ? [{ method: 'PATCH', path: `repos/${REPO}` }] : secondWrites }
  }
  return { calls, context: { repo: REPO, cli, now: () => time, sleep: (ms) => (time += ms) } }
}

test('the rerun flow waits until a dry run shows no change before the second run', () => {
  const { calls, context } = rerunContext({ previews: [PLAN_CHANGE, PLAN_CHANGE, PLAN_NO_CHANGE] })
  SCENARIOS.rerun.flow(context)
  assert.deepEqual(calls, ['real run', 'dry run', 'dry run', 'dry run', 'real run'])
})

test('the rerun flow fails and shows the plan when a dry run still shows a change at the deadline', () => {
  const { calls, context } = rerunContext({ previews: [PLAN_CHANGE] })
  assert.throws(() => SCENARIOS.rerun.flow(context), /still shows a change[\s\S]*private-vulnerability-reporting/)
  assert.equal(calls.filter((call) => call === 'real run').length, 1)
})

test('the rerun flow fails when the second run sends a write after a dry run shows no change', () => {
  const { context } = rerunContext({ previews: [PLAN_NO_CHANGE], secondWrites: [{ method: 'PUT', path: `repos/${REPO}/private-vulnerability-reporting` }] })
  assert.throws(() => SCENARIOS.rerun.flow(context), /The second run sent writes: PUT repos\/.*private-vulnerability-reporting/)
})
