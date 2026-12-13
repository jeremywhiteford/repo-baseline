import { readFileSync } from 'node:fs'

export const TEMPLATE_SOURCES = {
  '.github/workflows/conventional-commits.yml': '.github/workflows/conventional-commits.yml',
  '.github/workflows/dependabot-auto-merge.yml': '.github/workflows/dependabot-auto-merge.yml',
  '.github/scripts/check-conventional-title.mjs': '.github/scripts/check-conventional-title.mjs',
  '.github/dependabot.yml': '.github/dependabot.yml',
  '.github/pull_request_template.md': '.github/pull_request_template.md',
  'CONTRIBUTING.md': 'templates/CONTRIBUTING.md',
  'SECURITY.md': 'SECURITY.md',
}

export const TEMPLATE_PATHS = Object.keys(TEMPLATE_SOURCES)

const HEALTH_FOLDERS = ['', '.github/', 'docs/']

const inHealthFolders = (names) => HEALTH_FOLDERS.flatMap((folder) => names.map((name) => `${folder}${name}`))

const ACCEPTED_PATHS = {
  '.github/dependabot.yml': ['.github/dependabot.yml', '.github/dependabot.yaml'],
  '.github/pull_request_template.md': ['.github/pull_request_template.md', ...inHealthFolders(['pull_request_template.md', 'PULL_REQUEST_TEMPLATE.md'])],
  'CONTRIBUTING.md': inHealthFolders(['CONTRIBUTING.md']),
  'SECURITY.md': inHealthFolders(['SECURITY.md']),
}

export const acceptedPaths = (path) => [...new Set(ACCEPTED_PATHS[path] ?? [path])]

const ROOT = new URL('../', import.meta.url)

export function templateSource(path) {
  if (!Object.hasOwn(TEMPLATE_SOURCES, path)) throw new Error(`No template source for ${path}`)
  return TEMPLATE_SOURCES[path]
}

export function readTemplateFiles() {
  return TEMPLATE_PATHS.map((path) => ({ path, content: readFileSync(new URL(templateSource(path), ROOT), 'utf8') }))
}

export function withoutSection(content, heading) {
  const start = content.indexOf(`\n${heading}\n`)
  if (start === -1) return content
  const next = content.indexOf('\n## ', start + 1)
  return next === -1 ? content.slice(0, start + 1) : content.slice(0, start + 1) + content.slice(next + 1)
}

export function missingFiles(files, existingPaths) {
  return files.filter((file) => !existingPaths.has(file.path))
}

const fileStatus = (content, current) => {
  if (current === undefined) return 'missing'
  return current === content ? 'same' : 'different'
}

export function compareFiles(files, installed) {
  return files.map(({ path, content }) => ({ path, status: fileStatus(content, installed.get(path)) }))
}
