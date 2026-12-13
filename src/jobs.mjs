const JOBS = /^jobs:\s*(#.*)?$/
const JOB_KEY = /^\s*(['"]?)([\w-]+)\1:\s*(\{.*|#.*)?$/
const NAME = /^\s*name:\s*(.+)$/
const QUOTED = /^(['"])(.*)\1(\s+#.*)?$/
const COMMENT = /(?<!\s)\s+#.*$/
const LEADING_COMMENT = /^#.*$/
const CARRIAGE_RETURN = /\r\n?/g

const splitLines = (text) => text.replace(CARRIAGE_RETURN, '\n').split('\n')

const indent = (line) => line.length - line.trimStart().length

const isContent = (line) => line.trim() !== '' && !line.trim().startsWith('#')

const cleanValue = (value) => QUOTED.exec(value)?.[2] ?? value.replace(COMMENT, '').trim()

const jobsBlock = (lines) => {
  const start = lines.findIndex((line) => JOBS.test(line))
  if (start === -1) return []
  const rest = lines.slice(start + 1).filter(isContent)
  const end = rest.findIndex((line) => indent(line) === 0)
  return end === -1 ? rest : rest.slice(0, end)
}

const splitJobs = (lines) => {
  const keyIndent = indent(lines[0])
  const jobs = []
  for (const line of lines) {
    const key = indent(line) === keyIndent && JOB_KEY.exec(line)
    if (key) jobs.push({ key: key[2], lines: [] })
    else jobs.at(-1)?.lines.push(line)
  }
  return jobs
}

const jobName = ({ key, lines }) => {
  const childIndent = lines.length ? indent(lines[0]) : 0
  const name = lines.find((line) => indent(line) === childIndent && NAME.test(line))
  return name ? cleanValue(NAME.exec(name)[1]) : key
}

export function jobNames(workflowText) {
  const lines = jobsBlock(splitLines(workflowText))
  return lines.length ? splitJobs(lines).map(jobName) : []
}

const ON = /^["']?on["']?:\s*(.*)$/
const MERGE_GROUP = /\bmerge_group\b/
const MERGE_GROUP_ENTRY = /^\s*(-\s*)?merge_group\s*(:|$)/
const PULL_REQUEST = /\bpull_request(_target)?\b/
const PULL_REQUEST_ENTRY = /^\s*(-\s*)?pull_request(_target)?\s*(:|$)/

const onBlock = (lines) => {
  const rest = lines.filter(isContent)
  const start = rest.findIndex((line) => indent(line) === 0 && ON.test(line))
  if (start === -1) return { inline: '', block: [] }
  const after = rest.slice(start + 1)
  const end = after.findIndex((line) => indent(line) === 0)
  return { inline: ON.exec(rest[start])[1], block: end === -1 ? after : after.slice(0, end) }
}

const hasTrigger = (workflowText, inlinePattern, entryPattern) => {
  const { inline, block } = onBlock(splitLines(workflowText))
  const value = inline.replace(LEADING_COMMENT, '').replace(COMMENT, '').trim()
  if (value) return inlinePattern.test(value)
  const keyIndent = block.length ? indent(block[0]) : 0
  return block.some((line) => indent(line) === keyIndent && entryPattern.test(line))
}

export function hasMergeGroupTrigger(workflowText) {
  return hasTrigger(workflowText, MERGE_GROUP, MERGE_GROUP_ENTRY)
}

export function hasPullRequestTrigger(workflowText) {
  return hasTrigger(workflowText, PULL_REQUEST, PULL_REQUEST_ENTRY)
}
