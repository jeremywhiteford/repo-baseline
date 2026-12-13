import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const INSTALL = /^ *npx github:jeremywhiteford\/repo-baseline#(\S+) (.*)$/gm
const VERIFIED_TAG = /gh release verify (v\S+) -R jeremywhiteford\/repo-baseline/
const ATTESTED_SHA_REF = '$SHA'
const OPTION_ROW = /^\| `(--[\w-]+)(?: ([^`]+))?` \|/gm
const OPTIONS_HEADING = '## Options'
const SAMPLE_REPO = 'owner/repo'
const SAMPLE_VALUES = { '<name>': 'Tests', '<app-id>:<name>': '9876:Tests', '<n>': '1', '<setting>': 'has_wiki' }
const USAGE = 'Usage: repo-baseline'
const READ_CALL = ['api', '--method', 'GET']
const BIN = join('bin', 'repo-baseline.mjs')
const ARCHIVE_LIMIT = 64 * 1024 * 1024
const DOCS_DIR = 'docs'
const REAL_RUN_DOC = 'docs/real-run.md'

export const docPaths = (root) => [
  'README.md',
  'RECOVERY.md',
  ...readdirSync(join(root, DOCS_DIR), { recursive: true })
    .filter((path) => path.endsWith('.md'))
    .map((path) => join(DOCS_DIR, path))
    .sort(),
]
export const currentDocPaths = (root) => docPaths(root).filter((path) => path !== REAL_RUN_DOC)
export const readDocs = (root, paths) => paths.map((path) => readFileSync(join(root, path), 'utf8')).join('\n')

const createdDirs = []
process.on('exit', () => createdDirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

export const freshDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'repo-baseline-cli-'))
  createdDirs.push(dir)
  return dir
}

const sectionText = (readme, heading) => readme.split(/^(?=## )/m).find((section) => section.startsWith(heading)) ?? ''

const verifiedTag = (readme) => readme.match(VERIFIED_TAG)?.[1]
const resolvedRef = (readme, ref) => (ref === ATTESTED_SHA_REF ? verifiedTag(readme) : ref)

const commandInvocations = (readme) =>
  [...readme.matchAll(INSTALL)].map(([line, ref, args]) => ({ ref: resolvedRef(readme, ref), line: line.trim(), args: args.trim().split(/\s+/) }))

const sampleValue = (placeholder) => {
  const value = SAMPLE_VALUES[placeholder]
  if (!value) throw new Error(`The README option table uses ${placeholder}, which has no sample value.`)
  return value
}

const optionInvocations = (readme, ref) =>
  [...sectionText(readme, OPTIONS_HEADING).matchAll(OPTION_ROW)].map(([, option, placeholder]) => {
    const args = [SAMPLE_REPO, option, ...(placeholder ? [sampleValue(placeholder)] : [])]
    return { ref, line: `Options table: ${args.join(' ')}`, args }
  })

const currentRef = (readme) => sectionText(readme, '## Quickstart').match(/repo-baseline#(\S+) /)?.[1]

export const documentedInvocations = (readme) => [...commandInvocations(readme), ...optionInvocations(readme, currentRef(readme))]

const SAMPLE_BASE = `repos/${SAMPLE_REPO}`
const READ_ROUTES = {
  [SAMPLE_BASE]: { default_branch: 'main', visibility: 'public', permissions: { admin: true } },
  user: { login: 'octocat' },
  [`${SAMPLE_BASE}/git/ref/heads/main`]: { object: { sha: 'head-sha' } },
  [`${SAMPLE_BASE}/git/commits/head-sha`]: { tree: { sha: 'tree-sha' } },
  [`${SAMPLE_BASE}/rulesets`]: [],
  [`${SAMPLE_BASE}/automated-security-fixes`]: { enabled: false, paused: false },
}

const fakeGh = () => {
  const dir = freshDir()
  const script = [
    `#!${process.execPath}`,
    `const args = process.argv.slice(2)`,
    `require('node:fs').appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(args) + '\\n')`,
    `const routes = ${JSON.stringify(READ_ROUTES)}`,
    `const head = (status) => (args.includes('--include') ? 'HTTP/2.0 ' + status + '\\r\\n\\r\\n' : '')`,
    `const body = args[2] === 'GET' ? routes[args[3]] : undefined`,
    `if (body !== undefined) { process.stdout.write(head('200 OK') + JSON.stringify(body)); process.exit(0) }`,
    `process.stdout.write(head('404 Not Found') + '{"message":"Not Found"}')`,
    `process.stderr.write('gh: Not Found (HTTP 404)\\n')`,
    `process.exit(1)`,
  ].join('\n')
  writeFileSync(join(dir, 'gh'), script)
  chmodSync(join(dir, 'gh'), 0o755)
  return dir
}

const readCalls = (log) => {
  try {
    return readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
  } catch {
    return []
  }
}

const runPinned = (root, args) => {
  const ghDir = fakeGh()
  const log = join(ghDir, 'calls.jsonl')
  const env = { ...process.env, PATH: `${ghDir}:${process.env.PATH}`, FAKE_GH_LOG: log }
  const result = spawnSync(process.execPath, [join(root, BIN), ...args], { encoding: 'utf8', env })
  return { status: result.status, stderr: result.stderr, calls: readCalls(log) }
}

export const rejectedInvocations = (root, invocations) =>
  invocations.filter(({ args }) => runPinned(root, args).stderr.includes(USAGE))

export const isRead = (call) => READ_CALL.every((part, index) => call[index] === part)

const DRY_RUN = '--dry-run'
const asDryRun = (args) => (args.includes(DRY_RUN) ? args : [...args, DRY_RUN])

export const dryRuns = (root, invocations) => invocations.map(({ line, args }) => ({ line, ...runPinned(root, asDryRun(args)) }))

const run = (command, args, options) => {
  const result = spawnSync(command, args, options)
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed: ${result.stderr}`)
  return result.stdout
}

const packages = new Map()

const packCandidate = (root) => {
  const dir = freshDir()
  const args = ['pack', '--json', '--offline', '--no-update-notifier', '--pack-destination', dir, '--cache', join(dir, 'npm-cache')]
  const [{ filename }] = Object.values(JSON.parse(run('npm', args, { cwd: root, encoding: 'utf8' })))
  run('tar', ['-xzf', join(dir, filename), '-C', dir])
  return join(dir, 'package')
}

export const candidatePackage = (root) => {
  if (!packages.has(root)) packages.set(root, packCandidate(root))
  return packages.get(root)
}

const hasTag = (root, ref) => spawnSync('git', ['-C', root, 'rev-parse', '--verify', '--quiet', `refs/tags/${ref}`]).status === 0

const extractTag = (root, ref) => {
  const dir = freshDir()
  const archive = run('git', ['-C', root, 'archive', '--format=tar', ref], { maxBuffer: ARCHIVE_LIMIT })
  run('tar', ['-x', '-C', dir], { input: archive })
  return dir
}

const tags = new Map()

export const publishedTag = (root, ref) => {
  const key = `${root}#${ref}`
  if (!tags.has(key)) tags.set(key, hasTag(root, ref) ? extractTag(root, ref) : null)
  return tags.get(key)
}
