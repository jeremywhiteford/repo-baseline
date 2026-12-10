import { readFileSync } from 'node:fs'

export const TEMPLATE_PATHS = [
  '.github/workflows/conventional-commits.yml',
  '.github/workflows/dependabot-auto-merge.yml',
  '.github/scripts/check-conventional-title.mjs',
  '.github/dependabot.yml',
  '.github/pull_request_template.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
]

const TEMPLATE_SOURCES = { 'CONTRIBUTING.md': 'templates/CONTRIBUTING.md' }

const ROOT = new URL('../', import.meta.url)

export function templateSource(path) {
  return TEMPLATE_SOURCES[path] ?? path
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
