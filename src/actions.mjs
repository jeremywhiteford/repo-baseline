import { parseYaml } from './yaml.mjs'

const USES = 'uses'
const GITHUB_OWNED_PINNED = /^(actions|github)\/[\w./-]+@[0-9a-f]{40}$/

const usesIn = (key, value) => (key === USES && typeof value === 'string' ? [value] : [])

const usesValues = (node) => {
  if (Array.isArray(node)) return node.flatMap(usesValues)
  if (!(node instanceof Map)) return []
  return [...node].flatMap(([key, value]) => [...usesIn(key, value), ...usesValues(value)])
}

export function actionReferences(workflowText) {
  return usesValues(parseYaml(workflowText))
}

const isAllowed = (reference) => reference.startsWith('./') || GITHUB_OWNED_PINNED.test(reference)

export function actionViolations(references) {
  return references.filter((reference) => !isAllowed(reference))
}
