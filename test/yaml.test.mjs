import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseYaml } from '../src/yaml.mjs'

const map = (entries) => new Map(entries)

test('parses a block mapping with nested block mappings', () => {
  assert.deepEqual(parseYaml('on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n'), map([['on', 'push'], ['jobs', map([['build', map([['runs-on', 'ubuntu-latest']])]])]]))
})

test('parses a block sequence at the same indent as its key', () => {
  assert.deepEqual(parseYaml('steps:\n- one\n- two\nname: x\n'), map([['steps', ['one', 'two']], ['name', 'x']]))
})

test('parses a mapping that starts on the line of a sequence item', () => {
  assert.deepEqual(parseYaml('- name: a\n  uses: b\n- run: c\n'), [map([['name', 'a'], ['uses', 'b']]), map([['run', 'c']])])
})

test('parses an indented document', () => {
  assert.deepEqual(parseYaml('    uses: a\n'), map([['uses', 'a']]))
})

test('parses nested flow mappings and flow sequences', () => {
  assert.deepEqual(parseYaml('a: {b: c, d: [e, {f: g}], h: }\n'), map([['a', map([['b', 'c'], ['d', ['e', map([['f', 'g']])]], ['h', null]])]]))
})

test('parses a flow mapping that spans lines', () => {
  assert.deepEqual(parseYaml('a: {\n    b: c, # note\n    d: e\n  }\n'), map([['a', map([['b', 'c'], ['d', 'e']])]]))
})

test('parses a flow sequence that closes at the indent of its key', () => {
  assert.deepEqual(parseYaml('with:\n  args: [\n    a,\n    b\n  ]\n  next: c\n'), map([['with', map([['args', ['a', 'b']], ['next', 'c']])]]))
})

test('parses a flow mapping that closes at the indent of its key', () => {
  assert.deepEqual(parseYaml('a: {\n  b: c\n}\nd: e\n'), map([['a', map([['b', 'c']])], ['d', 'e']]))
})

test('parses double-quoted and single-quoted scalars', () => {
  assert.deepEqual(parseYaml(`a: "x \\"y\\" #z"\nb: 'it''s'\n`), map([['a', 'x "y" #z'], ['b', "it's"]]))
})

test('reads each escape that YAML 1.2 defines for a double-quoted scalar', () => {
  const text = 'a: "\\0\\a\\b\\t\\\t\\n\\v\\f\\r\\e\\ \\"\\/\\\\\\N\\_\\L\\P"\n'
  assert.equal(parseYaml(text).get('a'), '\0\x07\b\t\t\n\v\f\r\x1b "/\\\x85\xa0\u2028\u2029')
})

test('reads the hex and Unicode escapes of a double-quoted scalar', () => {
  assert.equal(parseYaml('a: "\\x41\\u00e9\\U0001F600"\n').get('a'), 'A\u00e9\u{1F600}')
})

test('joins the lines at an escaped line break in a double-quoted scalar', () => {
  assert.equal(parseYaml('a: "one\\\n    two"\n').get('a'), 'onetwo')
})

test('parses quoted keys in block and flow mappings', () => {
  assert.deepEqual(parseYaml(`"a": 1\n'b': {"c":2}\n`), map([['a', '1'], ['b', map([['c', '2']])]]))
})

test('reads a block scalar as text and not as structure', () => {
  assert.deepEqual(parseYaml('run: |\n  - uses: x\n  echo\nnext: y\n'), map([['run', '- uses: x\necho'], ['next', 'y']]))
})

test('reads a block scalar that is a sequence item', () => {
  assert.deepEqual(parseYaml('- >-\n  a: b\n- c\n'), ['a: b', 'c'])
})

test('removes a comment from a plain scalar', () => {
  assert.deepEqual(parseYaml('a: b # c\n# d\n'), map([['a', 'b']]))
})

test('joins a plain scalar that spans lines', () => {
  assert.deepEqual(parseYaml('if: a &&\n  b\n'), map([['if', 'a && b']]))
})

test('gives null for a key with no value', () => {
  assert.deepEqual(parseYaml('a:\nb: c\n'), map([['a', null], ['b', 'c']]))
})

test('accepts a document start marker on the first line', () => {
  assert.deepEqual(parseYaml('---\na: b\n'), map([['a', 'b']]))
})

test('resolves an alias to an anchored scalar', () => {
  assert.deepEqual(parseYaml('a: &x b\nc: *x # same\n'), map([['a', 'b'], ['c', 'b']]))
})

test('resolves an alias to an anchored block mapping', () => {
  assert.deepEqual(parseYaml('a: &x\n  b: c\nd: *x\n'), map([['a', map([['b', 'c']])], ['d', map([['b', 'c']])]]))
})

test('resolves an alias to an anchored block scalar', () => {
  assert.deepEqual(parseYaml('a: &s |\n  echo\nb: *s\n'), map([['a', 'echo'], ['b', 'echo']]))
})

test('resolves an alias to an anchored sequence item on the lines below the anchor', () => {
  const step = map([['uses', 'x']])
  assert.deepEqual(parseYaml('steps:\n  - &co\n    uses: x\n  - *co\n'), map([['steps', [step, step]]]))
})

test('resolves an alias to an anchored sequence item on the line of the anchor', () => {
  const step = map([['uses', 'x'], ['with', 'y']])
  assert.deepEqual(parseYaml('- &co uses: x\n  with: y\n- *co\n'), [step, step])
})

test('resolves anchors and aliases in flow collections', () => {
  assert.deepEqual(parseYaml('a: [&x b, *x]\nc: {d: &y e}\nf: *y\n'), map([['a', ['b', 'b']], ['c', map([['d', 'e']])], ['f', 'e']]))
})

test('resolves an alias to an anchored flow mapping on a sequence item', () => {
  const step = map([['uses', 'x']])
  assert.deepEqual(parseYaml('- &co { uses: x }\n- *co\n'), [step, step])
})

const rejects = (name, text, pattern) => test(name, () => assert.throws(() => parseYaml(text), pattern))

rejects('rejects a flow mapping that is not closed', 'a: {b: c\n', /line 1: .*not closed/)
rejects('rejects an alias with no anchor above it', 'a: b\nc: *x\n', /line 2: .*\*x/)
rejects('rejects text after an alias', 'a: &x b\nc: *x d\n', /line 2: /)
rejects('rejects a tag', 'if: !cancelled()\n', /line 1: tags/)
rejects('rejects a second document', 'a: b\n---\nc: d\n', /line 2: .*document/)
rejects('rejects a directive', '%YAML 1.2\na: b\n', /line 1: directives/)
rejects('rejects a duplicate key', 'a: b\na: c\n', /line 2: duplicate key a/)
rejects('rejects a duplicate key in a flow mapping', 'a: {b: 1, b: 2}\n', /duplicate key b/)
rejects('rejects indentation with a tab', 'a:\n\tb: c\n', /line 2: tab/)
rejects('rejects a complex key', '? a\n: b\n', /line 1: complex keys/)
rejects('rejects a line indented deeper than its siblings', 'a:\n    b: 1\n  c: 2\n', /line 3: .*indent/)
rejects('rejects an unknown escape in a double-quoted scalar', 'a: "\\q"\n', /line 1: the escape \\q is not supported/)
rejects('rejects a hex escape with too few digits', 'a: "\\x4"\n', /line 1: the escape \\x is not supported/)
rejects('rejects a code point above the Unicode range', 'a: "\\U00110000"\n', /line 1: the escape \\U00110000 is not a Unicode code point/)
rejects('rejects text after a flow mapping', 'a: {b: c} d\n', /line 1: /)
rejects('rejects a quoted scalar that is not closed', 'a: "b\n', /not closed/)

const nestedAliases = (levels) =>
  Array.from({ length: levels }, (_, level) => (level === 0 ? 'a0: &a0 [x, x, x, x, x, x, x, x, x]' : `a${level}: &a${level} [${Array(9).fill(`*a${level - 1}`).join(', ')}]`)).join('\n') + '\n'

rejects('rejects aliases that expand to more nodes than the limit', nestedAliases(9), /line \d+: the aliases expand to more than \d+ nodes/)

const longAlias = 'x'.repeat(1_000_000)
const longAliases = `a: &a ${longAlias}\n${Array.from({ length: 11 }, (_, index) => `b${index}: *a`).join('\n')}\n`

rejects('rejects aliases that expand to more scalar bytes than the limit', longAliases, /line \d+: the aliases expand to more than \d+ bytes/)

test('accepts aliases that expand to fewer nodes than the limit', () => {
  assert.equal(parseYaml(nestedAliases(4)).get('a3').length, 9)
})

test('reads a long run of spaces in a quoted scalar in linear time', () => {
  const spaces = ' '.repeat(80_000)
  const start = performance.now()
  assert.equal(parseYaml(`a: "x${spaces}y"\n`).get('a'), `x${spaces}y`)
  assert.ok(performance.now() - start < 1000)
})
