import { parseYaml } from './yaml.mjs'

const USES = 'uses'
const GITHUB_OWNED_PINNED = /^(actions|github)\/[\w./-]+@[0-9a-f]{40}$/
const PINNED = /@[0-9a-f]{40}$/
const GITHUB_OWNED = /^(actions|github)\//
const NOT_PINNED = 'not pinned to a full commit SHA'
const NOT_OWNED = 'not owned by GitHub'

const usesIn = (key, value) => (key === USES && typeof value === 'string' ? [value] : [])

const usesValues = (node, seen = new WeakSet()) => {
  if (node === null || typeof node !== 'object' || seen.has(node)) return []
  seen.add(node)
  if (Array.isArray(node)) return node.flatMap((value) => usesValues(value, seen))
  if (!(node instanceof Map)) return []
  return [...node].flatMap(([key, value]) => [...usesIn(key, value), ...usesValues(value, seen)])
}

export function actionReferences(workflowText) {
  return [...new Set(usesValues(parseYaml(workflowText)))]
}

const isAllowed = (reference) => reference.startsWith('./') || GITHUB_OWNED_PINNED.test(reference)

export function actionViolations(references) {
  return references.filter((reference) => !isAllowed(reference))
}

export function describeViolation(reference) {
  const causes = [PINNED.test(reference) ? null : NOT_PINNED, GITHUB_OWNED.test(reference) ? null : NOT_OWNED].filter(Boolean)
  return `${reference} (${causes.join(', ')})`
}
