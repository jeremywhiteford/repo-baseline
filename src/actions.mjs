const USES = /^\s*-?\s*uses:\s*["']?([^\s"'#]+)/gm
const GITHUB_OWNED_PINNED = /^(actions|github)\/[\w./-]+@[0-9a-f]{40}$/

export function actionReferences(workflowText) {
  return [...workflowText.matchAll(USES)].map((match) => match[1])
}

const isAllowed = (reference) => reference.startsWith('./') || GITHUB_OWNED_PINNED.test(reference)

export function actionViolations(references) {
  return references.filter((reference) => !isAllowed(reference))
}
