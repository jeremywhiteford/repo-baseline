import assert from 'node:assert/strict'
import { test } from 'node:test'

import { GITHUB_ACTIONS_APP_ID, RULESET_NAME, TITLE_CHECK, autoMergeRequest, mergeMethods, optionalRequests, rulesetBody, settingsRequests } from '../src/settings.mjs'

const requestFor = (requests, method, path) => requests.find((r) => r.method === method && r.path === path)

const ruleOf = (body, type) => body.rules.find((rule) => rule.type === type)

const actionsCheck = (context) => ({ context, appId: GITHUB_ACTIONS_APP_ID })

test('the ruleset protects the default branch with no bypass', () => {
  const body = rulesetBody({ checks: [], approvals: 0 })
  assert.equal(body.name, RULESET_NAME)
  assert.deepEqual(body.conditions.ref_name.include, ['~DEFAULT_BRANCH'])
  assert.deepEqual(body.bypass_actors, [])
  assert.equal(body.enforcement, 'active')
})

test('the ruleset keeps the bypass actors and the enforcement that it gets', () => {
  const bypassActors = [{ actor_id: 5, actor_type: 'Team', bypass_mode: 'always' }]
  const body = rulesetBody({ checks: [], approvals: 0, bypassActors, enforcement: 'evaluate' })
  assert.deepEqual([body.bypass_actors, body.enforcement], [bypassActors, 'evaluate'])
})

test('the ruleset blocks deletion and force pushes and keeps history linear', () => {
  const types = rulesetBody({ checks: [], approvals: 0 }).rules.map((rule) => rule.type)
  for (const type of ['deletion', 'non_fast_forward', 'required_linear_history']) {
    assert.ok(types.includes(type), type)
  }
})

test('the ruleset requires a squash-merged PR with resolved conversations and no approvals', () => {
  const { parameters } = ruleOf(rulesetBody({ checks: [], approvals: 0 }), 'pull_request')
  assert.equal(parameters.required_approving_review_count, 0)
  assert.equal(parameters.required_review_thread_resolution, true)
  assert.deepEqual(parameters.allowed_merge_methods, ['squash'])
})

test('the ruleset allows the given merge methods', () => {
  const { parameters } = ruleOf(rulesetBody({ checks: [], approvals: 0, mergeMethods: ['squash', 'rebase'] }), 'pull_request')
  assert.deepEqual(parameters.allowed_merge_methods, ['squash', 'rebase'])
})

test('the merge queue rebases each PR when the ruleset does not allow squash merge', () => {
  const { parameters } = ruleOf(rulesetBody({ checks: [], approvals: 0, mergeQueue: true, mergeMethods: ['rebase'] }), 'merge_queue')
  assert.equal(parameters.merge_method, 'REBASE')
})

test('the merge queue keeps an installed merge method that the ruleset allows', () => {
  const { parameters } = ruleOf(rulesetBody({ checks: [], approvals: 0, mergeQueue: true, queue: { merge_method: 'REBASE' }, mergeMethods: ['squash', 'rebase'] }), 'merge_queue')
  assert.equal(parameters.merge_method, 'REBASE')
})

test('the merge queue squash merges when the ruleset does not allow the installed method but allows squash', () => {
  const { parameters } = ruleOf(rulesetBody({ checks: [], approvals: 0, mergeQueue: true, queue: { merge_method: 'MERGE' }, mergeMethods: ['squash', 'rebase'] }), 'merge_queue')
  assert.equal(parameters.merge_method, 'SQUASH')
})

test('the merge queue rebases when the ruleset allows neither the installed method nor squash', () => {
  const { parameters } = ruleOf(rulesetBody({ checks: [], approvals: 0, mergeQueue: true, queue: { merge_method: 'SQUASH' }, mergeMethods: ['rebase'] }), 'merge_queue')
  assert.equal(parameters.merge_method, 'REBASE')
})

test('the merge methods after the run follow the kept merge settings', () => {
  const current = { allow_squash_merge: false, allow_merge_commit: true, allow_rebase_merge: true }
  assert.deepEqual(mergeMethods(current, []), ['squash'])
  assert.deepEqual(mergeMethods(current, ['allow_rebase_merge']), ['squash', 'rebase'])
  assert.deepEqual(mergeMethods(current, ['allow_rebase_merge', 'allow_squash_merge']), ['rebase'])
})

test('the ruleset requires each given check once', () => {
  const { parameters } = ruleOf(rulesetBody({ checks: [TITLE_CHECK, 'Tests', TITLE_CHECK].map(actionsCheck), approvals: 0 }), 'required_status_checks')
  assert.deepEqual(parameters.required_status_checks.map((check) => check.context), [TITLE_CHECK, 'Tests'])
  assert.equal(parameters.strict_required_status_checks_policy, true)
})

test('the ruleset has no status check rule when no check is required', () => {
  assert.equal(ruleOf(rulesetBody({ checks: [], approvals: 0 }), 'required_status_checks'), undefined)
})

test('the ruleset requires the given number of approvals', () => {
  const { parameters } = ruleOf(rulesetBody({ checks: [], approvals: 2 }), 'pull_request')
  assert.equal(parameters.required_approving_review_count, 2)
})

test('the repo allows squash merge only and deletes branches after merge', () => {
  const { body } = requestFor(settingsRequests('o/r', { isPublic: true, lockActions: true }), 'PATCH', 'repos/o/r')
  assert.equal(body.allow_squash_merge, true)
  assert.equal(body.allow_merge_commit, false)
  assert.equal(body.allow_rebase_merge, false)
  assert.equal(body.squash_merge_commit_title, 'PR_TITLE')
  assert.equal(body.delete_branch_on_merge, true)
})

test('Dependabot alerts and security updates are turned on', () => {
  const requests = settingsRequests('o/r', { isPublic: false, lockActions: true })
  assert.ok(requestFor(requests, 'PUT', 'repos/o/r/vulnerability-alerts'))
  assert.ok(requestFor(requests, 'PUT', 'repos/o/r/automated-security-fixes'))
})

test('Dependabot alerts stay on without the security updates request', () => {
  const requests = settingsRequests('o/r', { isPublic: false, lockActions: true, securityFixes: false })
  assert.ok(requestFor(requests, 'PUT', 'repos/o/r/vulnerability-alerts'))
  assert.equal(requestFor(requests, 'PUT', 'repos/o/r/automated-security-fixes'), undefined)
})

test('workflows get a read-only token that cannot approve PRs', () => {
  const requests = optionalRequests('o/r', { isPublic: false, lockActions: false })
  const { body } = requestFor(requests, 'PUT', 'repos/o/r/actions/permissions/workflow')
  assert.deepEqual(body, { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false })
})

test('a locked repo allows only GitHub-owned actions pinned to a SHA', () => {
  const requests = optionalRequests('o/r', { isPublic: false, lockActions: true })
  assert.equal(requestFor(requests, 'PUT', 'repos/o/r/actions/permissions').body.sha_pinning_required, true)
  assert.equal(requestFor(requests, 'PUT', 'repos/o/r/actions/permissions/selected-actions').body.github_owned_allowed, true)
})

test('an unlocked repo keeps its current action permissions', () => {
  const requests = optionalRequests('o/r', { isPublic: false, lockActions: false })
  assert.equal(requestFor(requests, 'PUT', 'repos/o/r/actions/permissions'), undefined)
})

test('secret scanning and push protection are turned on only for public repos', () => {
  const hasScanning = (isPublic) =>
    optionalRequests('o/r', { isPublic, lockActions: true }).some((r) => r.body?.security_and_analysis)
  assert.equal(hasScanning(true), true)
  assert.equal(hasScanning(false), false)
})

test('the repo settings hold no Actions or security write, so the ruleset write can come before them', () => {
  const paths = settingsRequests('o/r', { keep: [] }).map((r) => r.path)
  assert.deepEqual(paths, ['repos/o/r', 'repos/o/r/vulnerability-alerts', 'repos/o/r/automated-security-fixes'])
})

test('the repo settings leave auto-merge to its own request', () => {
  const body = requestFor(settingsRequests('o/r', { isPublic: false, lockActions: true }), 'PATCH', 'repos/o/r').body
  assert.equal('allow_auto_merge' in body, false)
})

test('the auto-merge request turns on auto-merge for the repo', () => {
  assert.deepEqual(autoMergeRequest('o/r'), { method: 'PATCH', path: 'repos/o/r', body: { allow_auto_merge: true } })
})

test('private vulnerability reporting is turned on only for public repos', () => {
  const hasReporting = (isPublic) =>
    Boolean(requestFor(optionalRequests('o/r', { isPublic, lockActions: true }), 'PUT', 'repos/o/r/private-vulnerability-reporting'))
  assert.equal(hasReporting(true), true)
  assert.equal(hasReporting(false), false)
})

test('code scanning default setup with CodeQL is turned on only for public repos', () => {
  const defaultSetup = (isPublic) =>
    requestFor(optionalRequests('o/r', { isPublic, lockActions: true }), 'PATCH', 'repos/o/r/code-scanning/default-setup')
  assert.deepEqual(defaultSetup(true).body, { state: 'configured' })
  assert.equal(defaultSetup(false), undefined)
})

test('the merge queue option adds a merge queue that squash merges', () => {
  const { parameters } = ruleOf(rulesetBody({ checks: [], approvals: 0, mergeQueue: true }), 'merge_queue')
  assert.deepEqual(parameters, {
    check_response_timeout_minutes: 60,
    grouping_strategy: 'ALLGREEN',
    max_entries_to_build: 5,
    max_entries_to_merge: 5,
    merge_method: 'SQUASH',
    min_entries_to_merge: 1,
    min_entries_to_merge_wait_minutes: 5,
  })
})

test('the merge queue keeps the installed parameters that the command supports', () => {
  const queue = { max_entries_to_merge: 2, grouping_strategy: 'HEADGREEN', unknown_field: true }
  const { parameters } = ruleOf(rulesetBody({ checks: [], approvals: 0, mergeQueue: true, queue }), 'merge_queue')
  assert.deepEqual([parameters.max_entries_to_merge, parameters.grouping_strategy, 'unknown_field' in parameters], [2, 'HEADGREEN', false])
})

test('the merge queue always squash merges', () => {
  const { parameters } = ruleOf(rulesetBody({ checks: [], approvals: 0, mergeQueue: true, queue: { merge_method: 'MERGE' } }), 'merge_queue')
  assert.equal(parameters.merge_method, 'SQUASH')
})

test('the merge queue option removes the rule that a PR branch must be up to date', () => {
  const { parameters } = ruleOf(rulesetBody({ checks: [actionsCheck('Tests')], approvals: 0, mergeQueue: true }), 'required_status_checks')
  assert.equal(parameters.strict_required_status_checks_policy, false)
})

test('the ruleset has no merge queue by default', () => {
  assert.equal(ruleOf(rulesetBody({ checks: [], approvals: 0 }), 'merge_queue'), undefined)
})

const statusChecksOf = (checks) => ruleOf(rulesetBody({ checks, approvals: 0 }), 'required_status_checks').parameters.required_status_checks

test('a check from GitHub Actions must come from the GitHub Actions app', () => {
  assert.deepEqual(statusChecksOf([actionsCheck('Tests')]), [{ context: 'Tests', integration_id: GITHUB_ACTIONS_APP_ID }])
})

test('a check from an external app must come from that app', () => {
  assert.deepEqual(statusChecksOf([{ context: 'Tests', appId: 9876 }]), [{ context: 'Tests', integration_id: 9876 }])
})

test('the ruleset requires a check name once for each app that reports it', () => {
  const checks = [actionsCheck('Tests'), { context: 'Tests', appId: 9876 }, { context: 'Tests', appId: 9876 }]
  assert.deepEqual(statusChecksOf(checks), [
    { context: 'Tests', integration_id: GITHUB_ACTIONS_APP_ID },
    { context: 'Tests', integration_id: 9876 },
  ])
})

test('the repo settings request leaves out each kept setting and sends the others', () => {
  const { body } = requestFor(settingsRequests('o/r', { isPublic: false, lockActions: true, keep: ['has_projects'] }), 'PATCH', 'repos/o/r')
  assert.equal('has_projects' in body, false)
  assert.equal(body.has_wiki, false)
})
