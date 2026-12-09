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

const ROOT = new URL('../', import.meta.url)

export function readTemplateFiles() {
  return TEMPLATE_PATHS.map((path) => ({ path, content: readFileSync(new URL(path, ROOT), 'utf8') }))
}

export function missingFiles(files, existingPaths) {
  return files.filter((file) => !existingPaths.has(file.path))
}
