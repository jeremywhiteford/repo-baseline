const NOT_FOUND = { ok: false, status: 404, data: null }

const answer = (data) => (data === null ? NOT_FOUND : { ok: true, status: 200, data })

export const fakeGh = (routes) => {
  const calls = []
  const gh = (method, path, body, options) => {
    calls.push({ method, path, body, ...options })
    const key = `${method} ${path}`
    if (Object.hasOwn(routes, key) && options?.include) return { ...answer(routes[key]), headers: routes[`HEADERS ${key}`] ?? {} }
    if (Object.hasOwn(routes, key)) return answer(routes[key])
    throw new Error(`The fake gh has no route for ${key}`)
  }
  return { gh, calls }
}

export const writesOf = (calls) => calls.filter((call) => call.method !== 'GET')

const ABSENT_FILES = {
  templateFiles: [
    '.github/workflows/conventional-commits.yml',
    '.github/workflows/dependabot-auto-merge.yml',
    '.github/scripts/check-conventional-title.mjs',
    '.github/dependabot.yml',
    '.github/pull_request_template.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
  ],
  otherAcceptedTemplatePaths: [
    '.github/dependabot.yaml',
    'pull_request_template.md',
    'PULL_REQUEST_TEMPLATE.md',
    '.github/PULL_REQUEST_TEMPLATE.md',
    'docs/pull_request_template.md',
    'docs/PULL_REQUEST_TEMPLATE.md',
    '.github/CONTRIBUTING.md',
    'docs/CONTRIBUTING.md',
    '.github/SECURITY.md',
    'docs/SECURITY.md',
  ],
  renovateConfigs: [
    'renovate.json',
    'renovate.json5',
    '.renovaterc',
    '.renovaterc.json',
    '.renovaterc.json5',
    '.github/renovate.json',
    '.github/renovate.json5',
    '.gitlab/renovate.json',
    '.gitlab/renovate.json5',
  ],
  packageManifest: ['package.json'],
  workflowFolder: ['.github/workflows'],
}

const ABSENT_REPO_PATHS = {
  baselineBranch: ['git/ref/heads/repo-baseline'],
  settingsNotReadable: ['actions/permissions', 'actions/permissions/selected-actions', 'actions/permissions/workflow', 'private-vulnerability-reporting', 'code-scanning/default-setup'],
  dependabotAlertsOff: ['vulnerability-alerts'],
}

const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/')

const contentsKey = (repo, branch, path) => `GET repos/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`

export const absentRoutes = (branch = 'main', repo = 'octo/app') =>
  Object.fromEntries([
    ...Object.values(ABSENT_FILES).flat().map((path) => [contentsKey(repo, branch, path), null]),
    ...Object.values(ABSENT_REPO_PATHS).flat().map((path) => [`GET repos/${repo}/${path}`, null]),
    [`GET repos/${repo}/branches/${encodePath(branch)}/protection`, null],
  ])

export const approving = { interactive: true, ask: () => 'y' }
