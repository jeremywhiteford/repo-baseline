import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseArgs } from '../src/args.mjs'
import { run } from '../src/run.mjs'
import { compareFiles, readTemplateFiles, withoutSection } from '../src/template.mjs'
import { absentRoutes, approving, fakeGh } from './fake-gh.mjs'

const REPO = 'octo/app'
const BASE = `repos/${REPO}`
const DEPENDABOT = '.github/dependabot.yml'
const GUIDE = 'CONTRIBUTING.md'
const SECURITY = 'SECURITY.md'
const AUTO_MERGE = '.github/workflows/dependabot-auto-merge.yml'

const encode = (text) => Buffer.from(text).toString('base64')

const template = (path) => readTemplateFiles().find((file) => file.path === path).content

const repoRoutes = (visibility = 'public') => ({
  ...absentRoutes(),
  [`GET ${BASE}`]: { default_branch: 'main', visibility, permissions: { admin: true } },
  [`GET ${BASE}/git/ref/heads/main`]: { object: { sha: 'head-sha' } },
  [`GET ${BASE}/rulesets`]: [],
})

const withFiles = (routes, files) => ({
  ...routes,
  ...Object.fromEntries(Object.entries(files).map(([path, text]) => [`GET ${BASE}/contents/${path}?ref=main`, { content: encode(text) }])),
})

const compareWith = (routes, argv = [REPO, '--compare']) => {
  const { gh, calls } = fakeGh(routes)
  const lines = []
  run(argv, { gh, ...approving, log: (line) => lines.push(line) })
  return { lines, writes: calls.filter((call) => call.method !== 'GET') }
}

const previousTemplate = (path) => template(path).replace(/\n[^\n]+\n$/, '\n')

const customized = (path) => `${template(path)}\nA rule that only this repo has.\n`

test('sorts each template file as same, missing, or different', () => {
  const files = [{ path: 'a', content: '1' }, { path: 'b', content: '2' }, { path: 'c', content: '3' }]
  const installed = new Map([['a', '1'], ['c', '4']])
  assert.deepEqual(compareFiles(files, installed), [
    { path: 'a', status: 'same' },
    { path: 'b', status: 'missing' },
    { path: 'c', status: 'different' },
  ])
})

test('parses the compare flag', () => {
  assert.equal(parseArgs([REPO, '--compare']).compare, true)
})

test('rejects the compare flag together with an option that changes the repo', () => {
  for (const extra of [['--check', 'Tests'], ['--approvals', '1'], ['--merge-queue'], ['--keep', 'has_wiki'], ['--reset'], ['--strict-checks']]) {
    assert.throws(() => parseArgs([REPO, '--compare', ...extra]), /--compare changes nothing/, extra.join(' '))
  }
})

test('a compare run sends no write', () => {
  assert.deepEqual(compareWith(repoRoutes()).writes, [])
})

test('a compare run names a template file that the repo has unchanged', () => {
  const { lines } = compareWith(withFiles(repoRoutes(), { [DEPENDABOT]: template(DEPENDABOT) }))
  assert.ok(lines.some((line) => line.startsWith('Same as the template:') && line.includes(DEPENDABOT)))
})

test('a compare run names a template file that the repo does not have', () => {
  const { lines } = compareWith(repoRoutes())
  assert.ok(lines.some((line) => line.startsWith('Missing:') && line.includes(SECURITY)))
})

test('a compare run names a file from a previous template as different', () => {
  const { lines } = compareWith(withFiles(repoRoutes(), { [GUIDE]: previousTemplate(GUIDE) }))
  assert.ok(lines.some((line) => line.startsWith('Different from the template:') && line.includes(GUIDE)))
})

test('a compare run names a file that the repo changed on purpose as different', () => {
  const { lines } = compareWith(withFiles(repoRoutes(), { [GUIDE]: customized(GUIDE) }))
  assert.ok(lines.some((line) => line.startsWith('Different from the template:') && line.includes(GUIDE)))
})

test('a compare run does not call a different file outdated', () => {
  const { lines } = compareWith(withFiles(repoRoutes(), { [GUIDE]: customized(GUIDE) }))
  assert.deepEqual(lines.filter((line) => line.includes(GUIDE)), [`Different from the template: ${GUIDE}`])
})

test('a compare run says that a different file can hold a change that the repo made on purpose', () => {
  const { lines } = compareWith(withFiles(repoRoutes(), { [GUIDE]: customized(GUIDE) }))
  assert.ok(lines.some((line) => line.includes('on purpose')))
})

test('a compare run gives no note about different files when no file is different', () => {
  const { lines } = compareWith(withFiles(repoRoutes(), { [DEPENDABOT]: template(DEPENDABOT) }))
  assert.equal(lines.some((line) => line.includes('on purpose')), false)
})

test('a compare run reports only the template files', () => {
  const { lines } = compareWith(repoRoutes())
  assert.equal(lines.some((line) => /vulnerability-alerts|rulesets|Applied/.test(line)), false)
})

test('a compare run with the dry-run flag gives the same report', () => {
  const routes = withFiles(repoRoutes(), { [GUIDE]: customized(GUIDE) })
  assert.deepEqual(compareWith(routes, [REPO, '--compare', '--dry-run']).lines, compareWith(routes).lines)
})

test('a compare run on a private repo does not ask for SECURITY.md', () => {
  const { lines } = compareWith(repoRoutes('private'))
  assert.equal(lines.some((line) => line.includes(SECURITY)), false)
})

const noRulesets = (routes) => {
  const { gh, calls } = fakeGh(routes)
  const forbidden = { ok: false, status: 403, data: null, message: 'Upgrade to GitHub Pro or make this repository public to enable this feature.' }
  return { gh: (method, path, body) => (method === 'GET' && path === `${BASE}/rulesets` ? forbidden : gh(method, path, body)), calls }
}

const compareWithoutRulesets = (files) => {
  const { gh } = noRulesets(withFiles(repoRoutes('private'), files))
  const lines = []
  run([REPO, '--compare'], { gh, ...approving, log: (line) => lines.push(line) })
  return lines
}

test('a compare run on a repo with no ruleset compares the guide with no branch rules', () => {
  const lines = compareWithoutRulesets({ [GUIDE]: withoutSection(template(GUIDE), '## Branch rules') })
  assert.ok(lines.some((line) => line.startsWith('Same as the template:') && line.includes(GUIDE)))
})

test('a compare run on a repo with no ruleset does not ask for the auto-merge workflow', () => {
  assert.equal(compareWithoutRulesets({}).some((line) => line.includes(AUTO_MERGE)), false)
})

const TITLE_WORKFLOW = '.github/workflows/conventional-commits.yml'
const OWN_TITLE_PATH = '.github/workflows/pull-request.yml'

const withOwnTitleJob = (routes) => ({
  ...routes,
  [`GET ${BASE}/contents/.github/workflows?ref=main`]: [{ name: 'pull-request.yml', path: OWN_TITLE_PATH }],
  [`GET ${BASE}/contents/${OWN_TITLE_PATH}?ref=main`]: { content: encode('on: pull_request\njobs:\n  title:\n    name: Conventional Commits\n') },
})

test('a compare run does not list the title workflow as missing when the repo has its own title job', () => {
  const { lines } = compareWith(withOwnTitleJob(repoRoutes()))
  assert.equal(lines.some((line) => line.startsWith('Missing: ') && line.includes(TITLE_WORKFLOW)), false, lines.join('\n'))
  assert.ok(lines.includes(`${OWN_TITLE_PATH} has a job named Conventional Commits, so the command does not add ${TITLE_WORKFLOW}.`), lines.join('\n'))
})

const TITLE_SCRIPT = '.github/scripts/check-conventional-title.mjs'
const listsMissing = (lines, path) => lines.some((line) => line.startsWith('Missing: ') && line.includes(path))

test('a compare run does not list the title script as missing when the repo has its own title job and a guide that does not name it', () => {
  const { lines } = compareWith(withFiles(withOwnTitleJob(repoRoutes()), { 'CONTRIBUTING.md': 'Run npm test.\n' }))
  assert.equal(listsMissing(lines, TITLE_SCRIPT), false, lines.join('\n'))
})

test('a compare run lists the title script as missing when the repo has its own title job and no guide', () => {
  const { lines } = compareWith(withOwnTitleJob(repoRoutes()))
  assert.ok(listsMissing(lines, TITLE_SCRIPT), lines.join('\n'))
})

test('a compare run on a rebase-only repo names the rebase versions of the merge files as same', () => {
  const routes = repoRoutes()
  routes[`GET ${BASE}`] = { ...routes[`GET ${BASE}`], allow_squash_merge: false, allow_rebase_merge: true }
  const rebase = (path) => template(path).replace(/--auto --squash/, '--auto --rebase').replace(/A squash merge uses[^\n]*/, 'A rebase merge puts each commit of your branch on the default branch. Give each commit a title in the same format.').replace(/The repo uses the PR body as the squash commit message, so the link also goes into the history\./, 'A rebase merge does not put the PR body in the history. Also put the issue in a commit message.')
  const { lines } = compareWith(withFiles(routes, { [AUTO_MERGE]: rebase(AUTO_MERGE), [GUIDE]: rebase(GUIDE) }))
  const same = lines.find((line) => line.startsWith('Same as the template:')) ?? ''
  assert.ok(same.includes(AUTO_MERGE) && same.includes(GUIDE), lines.join('\n'))
})
