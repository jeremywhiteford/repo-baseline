const JOBS = /^jobs:\s*(#.*)?$/
const JOB_KEY = /^\s*([\w-]+):\s*(#.*)?$/
const NAME = /^\s*name:\s*(.+)$/
const QUOTED = /^(['"])(.*)\1(\s+#.*)?$/
const COMMENT = /\s+#.*$/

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
    if (key) jobs.push({ key: key[1], lines: [] })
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
  const lines = jobsBlock(workflowText.split('\n'))
  return lines.length ? splitJobs(lines).map(jobName) : []
}
