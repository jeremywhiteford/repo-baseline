const RESET = '\x1b[0m'
const BOLD = '\x1b[1m'
const BOLD_YELLOW = '\x1b[1;33m'
const BOLD_RED = '\x1b[1;31m'
const YELLOW = '\x1b[33m'
const NUMBERED = /^( {2})(\d+\.)( .*)$/

const HEADINGS = [
  [(line) => line.startsWith('Changes to ') && line.endsWith(':'), BOLD_YELLOW],
  [(line) => line === 'Warnings:', BOLD_RED],
  [(line) => line === 'Notes:', BOLD],
]

export const paint = (line) => {
  const heading = HEADINGS.find(([matches]) => matches(line))
  if (heading) return `${heading[1]}${line}${RESET}`
  const numbered = line.match(NUMBERED)
  return numbered ? `${numbered[1]}${YELLOW}${numbered[2]}${RESET}${numbered[3]}` : line
}

export const wantsColour = ({ isTerminal, env }) => isTerminal && !env.NO_COLOR
