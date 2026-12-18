import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { actionReferences, actionViolations } from '../src/actions.mjs'
import { TEMPLATE_PATHS, TEMPLATE_SOURCES, missingFiles, readTemplateFiles, templateSource, withoutSection } from '../src/template.mjs'

test('reads every template file from this repo', () => {
  const files = readTemplateFiles()
  assert.deepEqual(files.map((file) => file.path), TEMPLATE_PATHS)
  assert.ok(files.every((file) => file.content.length > 0))
})

test('the template workflow uses only pinned GitHub-owned actions', () => {
  const workflow = readTemplateFiles().find((file) => file.path.endsWith('conventional-commits.yml'))
  assert.deepEqual(actionViolations(actionReferences(workflow.content)), [])
})

test('the template Dependabot config gives update PRs a Conventional Commits title', () => {
  const config = readTemplateFiles().find((file) => file.path === '.github/dependabot.yml')
  assert.match(config.content, /package-ecosystem: github-actions/)
  assert.match(config.content, /prefix: ci/)
  assert.match(config.content, /include: scope/)
})

const templateFile = (path) => readTemplateFiles().find((file) => file.path === path)

test('the template Dependabot config waits 7 days before it proposes a new release', () => {
  assert.match(templateFile('.github/dependabot.yml').content, /cooldown:\n\s+default-days: 7\n/)
})

const TITLE_WORKFLOW = '.github/workflows/conventional-commits.yml'

test('the title workflow runs for a merge queue', () => {
  const triggers = templateFile(TITLE_WORKFLOW).content.split('\non:\n')[1].split('\n\n')[0]
  assert.match(triggers, /^ {2}merge_group:/m)
})

test('the title workflow skips the title check for a merge queue, which has no PR title', () => {
  assert.match(templateFile(TITLE_WORKFLOW).content, /if: github\.event_name != 'merge_group'/)
})

test('the title workflow puts each merge queue run in its own concurrency group', () => {
  assert.match(templateFile(TITLE_WORKFLOW).content, /group: conventional-commits-\$\{\{ github\.event\.pull_request\.number \|\| github\.ref \}\}/)
})

const titleSteps = () => templateFile(TITLE_WORKFLOW).content.split('\n    steps:\n')[1].split('\n      - ')

test('the title workflow runs the title script from the base revision, so a PR cannot change its own check', () => {
  const [checkout] = titleSteps().filter((step) => step.includes('actions/checkout@'))
  assert.match(checkout, /ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/)
})

test('the title workflow checks out only the scripts folder of the base revision', () => {
  const [checkout] = titleSteps().filter((step) => step.includes('actions/checkout@'))
  assert.match(checkout, /sparse-checkout: \.github\/scripts\n/)
})

test('the title workflow uses the script from the PR only when the base revision has no script', () => {
  const fallback = titleSteps().filter((step) => step.includes('actions/checkout@'))[1]
  assert.match(fallback, /if: hashFiles\('\.github\/scripts\/check-conventional-title\.mjs'\) == ''/)
})

test('the title workflow gives the job read-only access to the repo', () => {
  assert.match(templateFile(TITLE_WORKFLOW).content, /\npermissions:\n {2}contents: read\n\n/)
})

const AUTO_MERGE = '.github/workflows/dependabot-auto-merge.yml'

test('the template Dependabot config puts each minor and patch action update in one PR', () => {
  assert.match(templateFile('.github/dependabot.yml').content, /groups:\n\s+github-actions:\n\s+patterns:\n\s+- "\*"\n\s+update-types:\n\s+- minor\n\s+- patch\n/)
})

test('the auto-merge workflow is a template file', () => {
  assert.ok(TEMPLATE_PATHS.includes(AUTO_MERGE))
})

test('the auto-merge workflow uses no action, so the action lock cannot block it', () => {
  assert.deepEqual(actionReferences(templateFile(AUTO_MERGE).content), [])
})

test('the auto-merge workflow runs only for Dependabot PRs', () => {
  assert.match(templateFile(AUTO_MERGE).content, /if: github\.event\.pull_request\.user\.login == 'dependabot\[bot\]'/)
})

test('the auto-merge workflow skips a push to a Dependabot branch by anyone else', () => {
  assert.match(templateFile(AUTO_MERGE).content, /&& github\.actor == 'dependabot\[bot\]'/)
})

test('the auto-merge workflow turns on auto-merge only for the PR of the minor and patch group', () => {
  const enableJob = templateFile(AUTO_MERGE).content.split('disable-auto-merge:')[0]
  assert.match(enableJob, /if: .*&& startsWith\(github\.event\.pull_request\.head\.ref, 'dependabot\/github_actions\/github-actions-'\)\n/)
})

test('the auto-merge workflow turns auto-merge off when anyone else pushes to a Dependabot PR', () => {
  const { content } = templateFile(AUTO_MERGE)
  assert.match(content, /if: github\.event\.pull_request\.user\.login == 'dependabot\[bot\]' && github\.actor != 'dependabot\[bot\]'/)
  assert.match(content, /gh pr merge --disable-auto "\$PR_URL"/)
})

test('the auto-merge workflow uses the pull_request trigger, not pull_request_target', () => {
  const { content } = templateFile(AUTO_MERGE)
  assert.match(content, /^\s+pull_request:/m)
  assert.equal(content.includes('pull_request_target'), false)
})

test('the auto-merge workflow turns on auto-merge with a squash merge', () => {
  assert.match(templateFile(AUTO_MERGE).content, /gh pr merge --auto --squash "\$PR_URL"/)
})

const PR_TEMPLATE = '.github/pull_request_template.md'

test('the pull request template is a template file', () => {
  assert.ok(TEMPLATE_PATHS.includes(PR_TEMPLATE))
})

test('the pull request template ends with an empty Issue section', () => {
  assert.match(templateFile(PR_TEMPLATE).content, /\n## Issue\n$/)
})

test('the pull request template has no GitHub keyword line that assumes a GitHub issue', () => {
  assert.doesNotMatch(templateFile(PR_TEMPLATE).content, /^(Closes|Fixes|Resolves|Refs) #/m)
})

test('the pull request template has no HTML comment that the squash commit would keep', () => {
  assert.equal(templateFile(PR_TEMPLATE).content.includes('<!--'), false)
})

test('CONTRIBUTING.md lists the keywords that link a PR to an issue', () => {
  const { content } = templateFile('CONTRIBUTING.md')
  assert.match(content, /## Link an issue/)
  for (const keyword of ['Closes #6', 'Closes owner/repo#6', 'Refs #6']) assert.ok(content.includes(keyword), keyword)
})

const linkSection = () => templateFile('CONTRIBUTING.md').content.split('\n## Link an issue\n')[1].split('\n## ')[0]

test('CONTRIBUTING.md tells a team with a different tracker to put the issue key or link in the PR body', () => {
  const section = linkSection()
  assert.match(section, /issue key or the link/)
  assert.match(section, /ABC-123/)
})

test('CONTRIBUTING.md tells the author to put the issue in the PR body', () => {
  assert.match(linkSection(), /Put the issue in the PR body\./)
})

test('CONTRIBUTING.md names no PR template heading, because a kept PR template can lack it', () => {
  assert.doesNotMatch(linkSection(), /`?#{1,6} \w/)
})

test('the package ships the source of every template file', async () => {
  const { files } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  const shipped = (path) => files.some((entry) => path === entry || path.startsWith(`${entry}/`))
  assert.deepEqual(TEMPLATE_PATHS.map(templateSource).filter((path) => !shipped(path)), [])
})

test('the package does not ship the contributing guide of this project', async () => {
  const { files } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(files.includes('CONTRIBUTING.md'), false)
})

test('the target CONTRIBUTING.md comes from the templates folder, not from the guide of this project', async () => {
  const source = await readFile(new URL('../templates/CONTRIBUTING.md', import.meta.url), 'utf8')
  assert.equal(templateSource('CONTRIBUTING.md'), 'templates/CONTRIBUTING.md')
  assert.equal(templateFile('CONTRIBUTING.md').content, source)
})

const SHARED_PATHS = [
  '.github/workflows/conventional-commits.yml',
  '.github/workflows/dependabot-auto-merge.yml',
  '.github/scripts/check-conventional-title.mjs',
  '.github/dependabot.yml',
  '.github/pull_request_template.md',
  'SECURITY.md',
]

test('a shared template file comes from its own path in this repo', () => {
  assert.deepEqual(SHARED_PATHS.map(templateSource), SHARED_PATHS)
})

test('the manifest names the source of each template path', () => {
  assert.deepEqual(Object.keys(TEMPLATE_SOURCES), TEMPLATE_PATHS)
})

test('the command adds exactly the shared files and the target CONTRIBUTING.md', () => {
  assert.deepEqual([...TEMPLATE_PATHS].sort(), [...SHARED_PATHS, 'CONTRIBUTING.md'].sort())
})

test('a path that the manifest does not list has no template source', () => {
  assert.throws(() => templateSource('README.md'), /README\.md/)
})

const packedFiles = () => {
  const env = { ...process.env, npm_config_cache: mkdtempSync(join(tmpdir(), 'npm-cache-')) }
  const output = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts', '--offline', '--no-update-notifier'], { env, encoding: 'utf8' })
  const [packed] = Object.values(JSON.parse(output))
  return packed.files.map((file) => file.path)
}

test('npm pack ships the source of every template file and not the guide of this project', () => {
  const files = packedFiles()
  assert.deepEqual(TEMPLATE_PATHS.map(templateSource).filter((path) => !files.includes(path)), [])
  assert.equal(files.includes('CONTRIBUTING.md'), false)
})

const projectGuide = () => readFile(new URL('../CONTRIBUTING.md', import.meta.url), 'utf8')

test('the contributing guide of this project gives the local CLI command and the test command', async () => {
  const guide = await projectGuide()
  assert.match(guide, /node bin\/repo-baseline\.mjs owner\/repo --dry-run/)
  assert.match(guide, /node --test 'test\/\*\.test\.mjs'/)
})

test('the contributing guide of this project names the template locations', async () => {
  const guide = await projectGuide()
  assert.match(guide, /src\/template\.mjs/)
  assert.match(guide, /templates\/CONTRIBUTING\.md/)
})

test('keeps only the template files that the target repo does not have', () => {
  const files = [{ path: 'a', content: '1' }, { path: 'b', content: '2' }]
  assert.deepEqual(missingFiles(files, new Set(['a'])), [{ path: 'b', content: '2' }])
})

test('SECURITY.md is a template file', () => {
  assert.ok(TEMPLATE_PATHS.includes('SECURITY.md'))
})

test('SECURITY.md sends a reporter to the private form from the new issue page and from the Security tab', () => {
  const { content } = templateFile('SECURITY.md')
  assert.match(content, /Open the \*\*Issues\*\* tab of this repo, and then select \*\*New issue\*\*/)
  assert.match(content, /Select \*\*Report a security vulnerability\*\*/)
  assert.match(content, /\*\*Report a vulnerability\*\* button on the \*\*Security\*\* tab/)
})

const guideText = '# Guide\n\nIntro.\n\n## Rules\n\nRule text.\n\n## Links\n\nLink text.\n'

test('removes a section up to the next heading', () => {
  assert.equal(withoutSection(guideText, '## Rules'), '# Guide\n\nIntro.\n\n## Links\n\nLink text.\n')
})

test('removes the last section up to the end of the text', () => {
  assert.equal(withoutSection(guideText, '## Links'), '# Guide\n\nIntro.\n\n## Rules\n\nRule text.\n\n')
})

test('keeps the text when it has no such section', () => {
  assert.equal(withoutSection(guideText, '## Other'), guideText)
})

test('the target CONTRIBUTING.md puts the protections of the ruleset in the Branch rules section', () => {
  const rules = templateFile('CONTRIBUTING.md').content.split('\n## Branch rules\n')[1].split('\n## ')[0]
  assert.match(rules, /Direct pushes, force pushes, and branch deletion are blocked/)
})
