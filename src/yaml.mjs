const COMMENT_ONLY = /^\s*(#.*)?$/
const LEADING_SPACES = /^ */
const DOCUMENT_START = /^---\s*(#.*)?$/
const DOCUMENT_MARKER = /^(---|\.\.\.)(\s|$)/
const SEQUENCE_ITEM = /^-(\s+|$)/
const COMPLEX_KEY = /^\?(\s|$)/
const PLAIN_KEY = /^(.*?):(?:\s+|$)(.*)$/
const QUOTED_KEY_END = /^\s*:(?:\s+|$)(.*)$/
const BLOCK_SCALAR = /^[|>][-+0-9]*\s*(#.*)?$/
const FLOW_START = /^["'{[]/
const FLOW_INDICATOR = /[,[\]{}]/
const FLOW_COLLECTION = /^[[{]/
const FLOW_END = /^\s*[\]}]/
const FLOW_PLAIN_END = /[\s,[\]{}]/
const SPACE_OR_COMMENT = /(?:\s+|#[^\n]*)*/y
const INLINE_COMMENT = /(^|\s)#.*$/
const LINE_BREAK = /(?<![ \t])[ \t]*\n[ \t]*|\n[ \t]*/g
const SINGLE_BODY = /^((?:[^']|'')*)'/
const DOUBLE_BODY = /^((?:[^"\\]|\\[\s\S])*)"/
const DOUBLE_PART = /\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|\n[ \t]*|[\s\S])|[^\\]+/g
const ESCAPES = { 0: '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0', L: '\u2028', P: '\u2029' }
const HEX_ESCAPE = /^[xuU]./
const ESCAPED_LINE_BREAK = /^\n/
const MAX_CODE_POINT = 0x10ffff
const ANCHOR = /^&([^\s,[\]{}]+)(?:\s+|$)/
const ALIAS = /^\*([^\s,[\]{}]+)/
const ANCHOR_NAME = /^&([^\s,[\]{}]+)/
const PROPERTIES = { '!': 'tags are not supported', '@': 'the @ character is reserved', '`': 'the ` character is reserved' }
const INDENT = 'the indentation does not match the lines above'
const CARRIAGE_RETURN = /\r\n?/g
const MAX_ALIAS_NODES = 100_000
const MAX_ALIAS_BYTES = 10 * 1024 * 1024

const fail = (number, message) => {
  throw new SyntaxError(`line ${number}: ${message}`)
}

const checkProperty = (number, char) => {
  if (char in PROPERTIES) fail(number, PROPERTIES[char])
}

const splitAnchor = (text) => {
  const match = ANCHOR.exec(text)
  if (!match) return { name: null, rest: text }
  const rest = text.slice(match[0].length)
  return { name: match[1], rest: rest.startsWith('#') ? '' : rest }
}

const remember = (anchors, name, value) => {
  if (name) anchors.names.set(name, value)
  return value
}

const childrenOf = (node) => {
  if (Array.isArray(node)) return node
  return node instanceof Map ? [...node.values()] : []
}

const nodeSize = (sizes, node) => {
  if (node === null || typeof node !== 'object') return { nodes: 1, bytes: typeof node === 'string' ? Buffer.byteLength(node) : 0 }
  if (!sizes.has(node)) {
    sizes.set(node, childrenOf(node).reduce((total, child) => {
      const size = nodeSize(sizes, child)
      return { nodes: total.nodes + size.nodes, bytes: total.bytes + size.bytes }
    }, { nodes: 1, bytes: 0 }))
  }
  return sizes.get(node)
}

const resolve = (anchors, number, name) => {
  if (!anchors.names.has(name)) fail(number, `the alias *${name} has no anchor above it`)
  const node = anchors.names.get(name)
  const size = nodeSize(anchors.sizes, node)
  anchors.expanded.nodes += size.nodes
  anchors.expanded.bytes += size.bytes
  if (anchors.expanded.nodes > MAX_ALIAS_NODES) fail(number, `the aliases expand to more than ${MAX_ALIAS_NODES} nodes`)
  if (anchors.expanded.bytes > MAX_ALIAS_BYTES) fail(number, `the aliases expand to more than ${MAX_ALIAS_BYTES} bytes`)
  return node
}

const checkMarker = (line, first) => {
  if (line.indent > 0) return
  if (line.raw.startsWith('%')) fail(line.number, 'directives are not supported')
  if (DOCUMENT_MARKER.test(line.raw) && !(first && DOCUMENT_START.test(line.raw))) fail(line.number, 'only one document is supported')
}

const structuralLines = (text) => {
  const lines = text
    .split('\n')
    .map((raw, index) => ({ raw, number: index + 1, indent: LEADING_SPACES.exec(raw)[0].length }))
    .filter((line) => !COMMENT_ONLY.test(line.raw))
  lines.forEach((line, index) => checkMarker(line, index === 0))
  return lines.length && DOCUMENT_START.test(lines[0].raw) ? lines.slice(1) : lines
}

const skipSpace = (reader) => {
  SPACE_OR_COMMENT.lastIndex = reader.position
  SPACE_OR_COMMENT.exec(reader.text)
  reader.position = SPACE_OR_COMMENT.lastIndex
}

const peek = (reader) => reader.text[reader.position]

const fold = (text) => text.replace(LINE_BREAK, ' ')

const codePoint = (escape, number) => {
  const value = Number.parseInt(escape.slice(1), 16)
  if (value > MAX_CODE_POINT) fail(number, `the escape \\${escape} is not a Unicode code point`)
  return String.fromCodePoint(value)
}

const unescapeOne = (escape, number) => {
  if (HEX_ESCAPE.test(escape)) return codePoint(escape, number)
  if (ESCAPED_LINE_BREAK.test(escape)) return ''
  return escape in ESCAPES ? ESCAPES[escape] : fail(number, `the escape \\${escape} is not supported`)
}

const unescape = (text, number) => text.replace(DOUBLE_PART, (part, escape) => (escape === undefined ? fold(part) : unescapeOne(escape, number)))

const readQuotedBody = (reader, body) => {
  const match = body.exec(reader.text.slice(reader.position + 1))
  if (!match) fail(reader.number, 'a quoted scalar is not closed')
  reader.position += match[0].length + 1
  return match[1]
}

const readQuoted = (reader) =>
  peek(reader) === "'" ? fold(readQuotedBody(reader, SINGLE_BODY)).replaceAll("''", "'") : unescape(readQuotedBody(reader, DOUBLE_BODY), reader.number)

const endsFlowPlain = (text, index) => {
  const char = text[index]
  if (FLOW_INDICATOR.test(char)) return true
  if (char === ':') return index + 1 === text.length || FLOW_PLAIN_END.test(text[index + 1])
  return char === '#' && /\s/.test(text[index - 1])
}

const readFlowPlain = (reader) => {
  const start = reader.position
  while (reader.position < reader.text.length && !endsFlowPlain(reader.text, reader.position)) reader.position += 1
  return reader.text.slice(start, reader.position).replace(/\s+/g, ' ').trim() || null
}

const closes = (reader, char, name) => {
  skipSpace(reader)
  if (reader.position >= reader.text.length) fail(reader.number, `a flow ${name} is not closed`)
  return peek(reader) === char
}

const expectComma = (reader) => {
  if (peek(reader) !== ',') fail(reader.number, `expected a comma, found ${peek(reader)}`)
  reader.position += 1
}

const addEntry = (entries, number, key, value) => {
  if (entries.has(key)) fail(number, `duplicate key ${key}`)
  entries.set(key, value)
}

const readFlowEntry = (reader) => {
  const key = readFlowNode(reader)
  if (typeof key !== 'string') fail(reader.number, 'complex keys are not supported')
  skipSpace(reader)
  if (peek(reader) !== ':') return [key, null]
  reader.position += 1
  skipSpace(reader)
  return [key, ',}'.includes(peek(reader) ?? '') ? null : readFlowNode(reader)]
}

const readFlowCollection = (reader, close, name, readItem) => {
  reader.position += 1
  const items = []
  while (!closes(reader, close, name)) {
    items.push(readItem(reader))
    if (!closes(reader, close, name)) expectComma(reader)
  }
  reader.position += 1
  return items
}

const readFlowMapping = (reader) => {
  const entries = new Map()
  for (const [key, value] of readFlowCollection(reader, '}', 'mapping', readFlowEntry)) addEntry(entries, reader.number, key, value)
  return entries
}

const readFlowName = (reader, pattern) => {
  const [text, name] = pattern.exec(reader.text.slice(reader.position))
  reader.position += text.length
  return name
}

const readFlowNode = (reader) => {
  skipSpace(reader)
  const char = peek(reader)
  if (char === '&') return remember(reader.anchors, readFlowName(reader, ANCHOR_NAME), readFlowNode(reader))
  if (char === '*') return resolve(reader.anchors, reader.number, readFlowName(reader, ALIAS))
  checkProperty(reader.number, char)
  if (char === '{') return readFlowMapping(reader)
  if (char === '[') return readFlowCollection(reader, ']', 'sequence', readFlowNode)
  if (char === '"' || char === "'") return readQuoted(reader)
  return readFlowPlain(reader)
}

const readBlockPlain = (text) =>
  text
    .split('\n')
    .map((line) => line.replace(INLINE_COMMENT, '').trim())
    .filter(Boolean)
    .join(' ') || null

const parseValueText = (text, number, anchors) => {
  const value = text.trimStart()
  if (value[0] !== '*') checkProperty(number, value[0])
  if (!FLOW_START.test(value) && value[0] !== '*') return readBlockPlain(value)
  const reader = { text: value, position: 0, number, anchors }
  const node = readFlowNode(reader)
  skipSpace(reader)
  if (reader.position < value.length) fail(number, 'unexpected text after a value')
  return node
}

const splitQuotedKey = (number, text) => {
  const reader = { text, position: 0, number }
  const key = readQuoted(reader)
  const match = QUOTED_KEY_END.exec(text.slice(reader.position))
  return match && { key, rest: match[1].startsWith('#') ? '' : match[1] }
}

const splitKey = (number, text) => {
  if (text.startsWith('"') || text.startsWith("'")) return splitQuotedKey(number, text)
  if (FLOW_START.test(text) || SEQUENCE_ITEM.test(text)) return null
  const match = PLAIN_KEY.exec(text)
  if (!match || !match[1] || /(^|\s)#/.test(match[1])) return null
  return { key: match[1].trimEnd(), rest: match[2].startsWith('#') ? '' : match[2] }
}

const current = (state) => state.lines[state.index]

const columnOf = (state) => (state.offset?.index === state.index ? state.offset.column : current(state).indent)

const textAt = (state, column) => {
  const line = current(state)
  const text = line.raw.slice(column)
  if (text.startsWith('\t')) fail(line.number, 'tab characters are not allowed in indentation')
  return text
}

const isAt = (state, column) => Boolean(current(state)) && columnOf(state) === column

const takeDeeper = (state, parent) => {
  const start = state.index
  while (current(state) && current(state).indent > parent) state.index += 1
  return state.lines.slice(start, state.index)
}

const readBlockScalar = (state, parent) => {
  const lines = takeDeeper(state, parent)
  const indent = lines.length ? lines[0].indent : 0
  return lines.map((line) => line.raw.slice(Math.min(indent, line.indent))).join('\n')
}

const takeFlowEnd = (state, text, parent) => {
  const line = current(state)
  if (!FLOW_COLLECTION.test(text) || !line || line.indent !== parent || !FLOW_END.test(line.raw)) return []
  state.index += 1
  return [line]
}

const parseInlineValue = (state, text, parent) => {
  const { number } = current(state)
  state.index += 1
  if (BLOCK_SCALAR.test(text)) return readBlockScalar(state, parent)
  const continuation = [...takeDeeper(state, parent), ...takeFlowEnd(state, text, parent)].map((line) => line.raw)
  return parseValueText([text, ...continuation].join('\n'), number, state.anchors)
}

const deeperLine = (state, column) => {
  state.index += 1
  const next = current(state)
  return next && next.indent > column ? next : null
}

const parseEntryValue = (state, text, column) => {
  const { name, rest } = splitAnchor(text)
  return remember(state.anchors, name, parseEntryBody(state, rest, column))
}

const parseEntryBody = (state, rest, column) => {
  if (rest) return parseInlineValue(state, rest, column)
  const deeper = deeperLine(state, column)
  if (deeper) return parseNode(state, deeper.indent, column)
  return isAt(state, column) && SEQUENCE_ITEM.test(textAt(state, column)) ? parseSequence(state, column) : null
}

const checkEnd = (state, column) => {
  const line = current(state)
  if (line && line.indent > column) fail(line.number, INDENT)
}

const parseMapping = (state, column) => {
  const entries = new Map()
  while (isAt(state, column)) {
    const { number } = current(state)
    const split = splitKey(number, textAt(state, column))
    if (!split) fail(number, INDENT)
    addEntry(entries, number, split.key, parseEntryValue(state, split.rest, column))
  }
  checkEnd(state, column)
  return entries
}

const parseItem = (state, column) => {
  const text = textAt(state, column)
  const content = text.replace(SEQUENCE_ITEM, '')
  if (!content || content.startsWith('#')) {
    const deeper = deeperLine(state, column)
    return deeper ? parseNode(state, deeper.indent, column) : null
  }
  state.offset = { index: state.index, column: column + text.length - content.length }
  return parseNode(state, state.offset.column, column)
}

const parseSequence = (state, column) => {
  const items = []
  while (isAt(state, column) && SEQUENCE_ITEM.test(textAt(state, column))) items.push(parseItem(state, column))
  checkEnd(state, column)
  return items
}

const parseAnchoredNode = (state, column, parent, { name, rest }) => {
  if (!rest) return remember(state.anchors, name, deeperLine(state, parent) ? parseNode(state, current(state).indent, parent) : null)
  const line = current(state)
  state.lines = state.lines.with(state.index, { ...line, raw: line.raw.slice(0, column) + rest })
  return remember(state.anchors, name, parseNode(state, column, parent))
}

const parseNode = (state, column, parent) => {
  const { number } = current(state)
  const text = textAt(state, column)
  if (ANCHOR.test(text)) return parseAnchoredNode(state, column, parent, splitAnchor(text))
  checkProperty(number, text[0])
  if (SEQUENCE_ITEM.test(text)) return parseSequence(state, column)
  if (COMPLEX_KEY.test(text)) fail(number, 'complex keys are not supported')
  if (splitKey(number, text)) return parseMapping(state, column)
  return parseInlineValue(state, text, parent)
}

export function parseYaml(text) {
  const state = { lines: structuralLines(text.replace(CARRIAGE_RETURN, '\n')), index: 0, offset: null, anchors: { names: new Map(), sizes: new WeakMap(), expanded: { nodes: 0, bytes: 0 } } }
  if (!state.lines.length) return null
  const value = parseNode(state, state.lines[0].indent, -1)
  const rest = current(state)
  if (rest) fail(rest.number, INDENT)
  return value
}
