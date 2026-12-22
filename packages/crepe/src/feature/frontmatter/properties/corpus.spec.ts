import { describe, expect, test } from 'vitest'
import { isMap, isScalar, isSeq, parseDocument, visit, type Pair } from 'yaml'

import type { ListItem, Property, PropertyEdit, PropertyType } from './model'

import { readProperties, writeProperty } from './model'
import { typedInYaml11 } from './scalar'

// Frontmatters as the tools that use them write them. Each one is a
// text between the fences.
const corpus: Record<string, string> = {
  jekyll: [
    'layout: post',
    'title:  "Welcome to Jekyll!"',
    'date:   2015-11-10 15:32:14 -0300',
    'categories: jekyll update',
    'published: true',
  ].join('\n'),
  hugo: [
    'title: "My First Post"',
    'date: 2024-01-15T10:30:00',
    'draft: false',
    'tags: ["hugo", "blog"]',
    'weight: 10',
    'summary: >-',
    '  A short summary',
    '  on two lines.',
  ].join('\n'),
  obsidian: [
    'aliases:',
    '  - First note',
    '  - Note one',
    'tags:',
    '  - daily',
    '  - "#journal"',
    'created: 2024-03-01',
    'rating: 4.5',
    'cssclasses: []',
    'done: false',
  ].join('\n'),
  docusaurus: [
    'id: intro',
    'sidebar_position: 1',
    "sidebar_label: 'Getting started'   # shown in the sidebar",
    'slug: /',
    'description: |',
    '  Learn how to set up the project',
    '  in a few minutes.',
    'keywords: [docs, setup]',
    'hide_table_of_contents: false',
  ].join('\n'),
  astro: [
    '# Blog post',
    "title: 'Astro 5.0'",
    'pubDate: 2024-12-03',
    'description: "What\'s new"',
    'author: Astro Team',
    '',
    'heroImage: /blog/astro-5.webp',
    'tags:',
    '    - release',
    '    - astro',
  ].join('\n'),
  crlf: [
    'title: CRLF',
    'count: 3',
    'list:',
    '  - a',
    '  - b',
    'note: |',
    '  one',
    '  two',
  ].join('\r\n'),
  flow: '{title: Flow, n: 2, ok: true, tags: [a, b], empty}',
  scripts: [
    '"title": "\u65e5\u672c\u8a9e\u306e\u30bf\u30a4\u30c8\u30eb 🎉"',
    "'\u4f5c\u8005': \u5c71\u7530",
    'emoji: 🚀',
    '"key with spaces": value',
    'tags: [\u4e2d\u6587, \ud55c\uad6d\uc5b4]',
  ].join('\n'),
  comments: [
    '# Top comment',
    '',
    'title: Hello   # trailing comment',
    '# between',
    'count: 42 # answer',
    'empty:',
    'nothing: ~ # nothing',
    'draft: no   # a string in YAML 1.2',
    'list: # the list',
    '  - x   # first',
    '  # inside',
    '  - y',
    '',
  ].join('\n'),
  numbers: [
    'id: 12345678901234567890',
    'hex: 0x1F',
    'float: 1.50',
    'neg: -3',
    'exp: 1e3',
    'at: 2026-05-06 07:08',
  ].join('\n'),
}

const texts = [
  'Hello world',
  'true',
  '123',
  '2026-01-01',
  'null',
  '',
  ' leading',
  'trailing ',
  'a # b',
  'a: b',
  'line one\nline two',
  'it\'s "quoted"',
  '\u65e5\u672c\u8a9e',
  '🎉 emoji',
  '- dash',
  '[x]',
  'yes',
  'ends with a line break\n',
  'two line breaks\n\n',
]
const numbers = [
  '0',
  '-1.5',
  '42',
  '12345678901234567890',
  '1e3',
  '1.50',
  '007',
  '+1',
  '-.5',
  '1e300',
  '',
]

// The forms of a number that YAML 1.1 readers, such as Psych and
// js-yaml 3, read as a number.
const YAML_11_NUMBER =
  /^-?(?:0|[1-9][0-9]*)$|^-?[0-9]+\.[0-9]+(?:e[-+][0-9]+)?$/
const dates = ['2027-02-03', '']
const datetimes = ['2027-02-03T04:05', '2027-02-03T04:05:06', '']
const items = ['new', 'true', 'a, b', '42', '#tag']

// The edits to try on a property, and the property each one must give.
function editsOf(property: Property): [PropertyEdit, Property][] {
  const { key } = property
  const nullText: Property = {
    key,
    type: 'text',
    value: null,
    text: '',
    multiline: false,
  }
  switch (property.type) {
    case 'text':
      // A text is what the field shows: it must read back as itself.
      return texts.map((text) => [
        { kind: 'text', key, text },
        {
          ...property,
          value: text === '' && property.value === null ? null : text,
          text,
          multiline: false,
        },
      ])
    case 'number':
      return numbers.map((text) => [
        { kind: 'number', key, text },
        text === ''
          ? nullText
          : {
              key,
              type: 'number',
              value: /^[-+]?\d+$/.test(text)
                ? String(BigInt(text))
                : String(Number(text)),
            },
      ])
    case 'checkbox':
      return [
        [
          { kind: 'checkbox', key, checked: !property.value },
          { key, type: 'checkbox', value: !property.value },
        ],
      ]
    case 'date':
      return dates.map((text) => [
        { kind: 'date', key, text },
        text === '' ? nullText : { key, type: 'date', value: text },
      ])
    case 'datetime':
      return datetimes.map((text) => {
        const hadSeconds = property.value.length > 16
        let value = text
        if (text && hadSeconds && text.length === 16) value += ':00'
        return [
          { kind: 'datetime', key, text },
          text === '' ? nullText : { key, type: 'datetime', value },
        ]
      })
    case 'list': {
      const list = property.value
      const string = (text: string): ListItem => ({ text, kind: 'string' })
      const edits: [PropertyEdit, Property][] = []
      const uniform =
        new Set(list.map((item) => item.kind)).size === 1 ? list[0]?.kind : null
      for (const text of items) {
        if (list.length > 0) {
          const kind = list[0]!.kind
          const typed = kind === 'number' && /^\d+$/.test(text)
          const value = list.slice()
          value[0] = typed ? { text, kind } : string(text)
          edits.push([
            { kind: 'item', key, index: 0, text },
            { ...property, value },
          ])
        }
        const typed = uniform === 'number' && /^\d+$/.test(text)
        edits.push([
          { kind: 'addItem', key, text },
          {
            ...property,
            value: [...list, typed ? { text, kind: 'number' } : string(text)],
          },
        ])
      }
      for (const index of new Set([0, list.length - 1])) {
        if (index < 0 || index >= list.length) continue
        edits.push([
          { kind: 'removeItem', key, index },
          { ...property, value: list.filter((_, i) => i !== index) },
        ])
      }
      return edits
    }
  }
}

// Whether two properties look the same in the table. A text is
// compared by what its field shows.
function same(a: Property, b: Property) {
  if (a.key !== b.key || a.type !== b.type) return false
  if (a.type === 'text' && b.type === 'text')
    return a.text === b.text && (a.value === null) === (b.value === null)
  return JSON.stringify(a.value) === JSON.stringify(b.value)
}

function lineEnd(text: string, pos: number) {
  const index = text.indexOf('\n', pos)
  return index < 0 ? text.length : index
}

// The part of the text that holds the value of a key, found apart from
// the writer. A write may change only this part.
function valueRegion(
  text: string,
  key: string,
  empty: boolean
): [number, number] {
  const doc = parseDocument(text, { keepSourceTokens: true })
  const map = doc.contents
  if (!isMap(map)) throw new Error('no map')
  const pair = (map.items as Pair[]).find(
    (pair) => isScalar(pair.key) && pair.key.value === key
  )!
  const keyEnd = (pair.key as { range: number[] }).range[1]!
  const node = pair.value
  if (node == null) return [keyEnd, keyEnd]
  if (isScalar(node)) {
    const range = node.range!
    // An empty value of a block map goes from the colon on, as `key:`.
    if (empty && !map.flow) return [text.indexOf(':', keyEnd) + 1, range[1]]
    return [range[0], range[1]]
  }
  if (!isSeq(node)) throw new Error('not a list')
  // The first item of an empty flow list can make a block list, from the
  // colon to the end of the line.
  if (node.flow && node.items.length === 0)
    return [text.indexOf(':', keyEnd) + 1, lineEnd(text, node.range![1])]
  if (node.flow) return [node.range![0], node.range![1]]
  // A block list: from the colon of the key to the end of the line of the
  // last item, with the line breaks around its lines.
  const colon = text.indexOf(':', keyEnd) + 1
  const end = lineEnd(text, node.range![1])
  return [colon, end + (text.startsWith('\r\n', end) ? 2 : 1)]
}

interface Case {
  name: string
  edit: PropertyEdit
  result: string
}

function runCorpus(): { cases: number; failures: Case[] } {
  const failures: Case[] = []
  let cases = 0
  for (const [name, text] of Object.entries(corpus)) {
    const read = readProperties(text)
    if (read.kind !== 'properties') throw new Error(`${name}: ${read.reason}`)
    for (const property of read.properties) {
      for (const [edit, intended] of editsOf(property)) {
        const fail = (result: string) =>
          failures.push({ name: `${name}.${property.key}`, edit, result })
        const result = writeProperty(text, edit)
        cases++
        if (result.kind === 'unchanged') {
          if (!same(intended, property)) fail('unchanged')
          continue
        }
        if (result.kind !== 'write') {
          fail(result.kind)
          continue
        }
        const next = result.text
        // The bytes out of the region of the value stay.
        const empty =
          (edit.kind === 'number' ||
            edit.kind === 'date' ||
            edit.kind === 'datetime') &&
          edit.text.trim() === ''
        const [from, to] = valueRegion(text, property.key, empty)
        if (
          next.slice(0, from) !== text.slice(0, from) ||
          next.slice(next.length - (text.length - to)) !== text.slice(to)
        ) {
          fail('changed out of the value')
          continue
        }
        // The text reads back as intended.
        const again = readProperties(next)
        if (again.kind !== 'properties') {
          fail(`reads as source: ${again.reason}`)
          continue
        }
        const expected = read.properties.map((p) =>
          p.key === property.key ? intended : p
        )
        if (
          again.properties.length !== expected.length ||
          !again.properties.every((p, i) => same(p, expected[i]!))
        ) {
          fail('reads back wrong')
          continue
        }
        // A number is in a form that YAML 1.1 reads as a number.
        if (edit.kind === 'number' && edit.text !== '') {
          const source = next.slice(
            result.from,
            result.to + next.length - text.length
          )
          if (!YAML_11_NUMBER.test(source.trim()))
            fail(`not a YAML 1.1 number: ${source}`)
        }
        // The same edit again is no change.
        if (
          writeProperty(next, edit).kind !== 'unchanged' &&
          edit.kind !== 'addItem' &&
          edit.kind !== 'removeItem'
        )
          fail('writes again')
      }
    }
  }
  return { cases, failures }
}

describe('the corpus', () => {
  test('reads every text as a table', () => {
    for (const [name, text] of Object.entries(corpus))
      expect(readProperties(text).kind, name).toBe('properties')
  })

  test('writes every value exactly, but for the listed cases', () => {
    const { cases, failures: found } = runCorpus()
    expect(cases).toBeGreaterThan(400)
    const failures = found.map(
      ({ name, edit, result }) =>
        `${name} ${edit.kind} ${JSON.stringify('text' in edit ? edit.text : 'index' in edit ? edit.index : 'checked' in edit ? edit.checked : '')}: ${result}`
    )
    expect(failures).toEqual([])
  })
})

// The changes of whole properties: add, remove, rename and a change of
// the type. The bounds of each change are found apart from the writer.

const TYPES: PropertyType[] = [
  'text',
  'number',
  'checkbox',
  'date',
  'datetime',
  'list',
]
const names = [
  'renamed',
  'new key',
  'a: b',
  '#x',
  ' lead',
  'trail ',
  'true',
  '1',
  'null',
  'yes',
  '\u6807\u9898',
  '🎉 emoji',
  "it's",
  'a,b',
  '---',
  '...',
  'a:b',
]

interface KeySpan {
  key: string
  keyRange: [number, number]
  // The end of the source of the value, or of the key with no value.
  end: number
}

function pairsOf(text: string): { flow: boolean; pairs: KeySpan[] } {
  const doc = parseDocument(text, { keepSourceTokens: true })
  const map = doc.contents
  if (map == null) return { flow: false, pairs: [] }
  if (!isMap(map)) throw new Error('no map')
  return {
    flow: !!map.flow,
    pairs: (map.items as Pair[]).map((pair) => {
      const key = pair.key as { value: string; range: number[] }
      const value = pair.value as { range: number[] } | null
      return {
        key: key.value,
        keyRange: [key.range[0]!, key.range[1]!],
        end: value?.range[1] ?? key.range[1]!,
      }
    }),
  }
}

const isCommentLine = (line: string) => line.trimStart().startsWith('#')

// The end of what belongs to a property of a block map: the end of the
// line of its value, and the more indented comment lines after it.
function ownEnd(text: string, pair: KeySpan) {
  let end = text[pair.end - 1] === '\n' ? pair.end - 1 : lineEnd(text, pair.end)
  if (text[end - 1] === '\r') end--
  const lines = text.slice(end).split('\n').slice(1)
  let pos = end
  for (const line of lines) {
    const next = pos + 1 + line.length
    if (line.trim() === '') {
      pos = next
      continue
    }
    if (!isCommentLine(line) || !/^\s/.test(line)) break
    pos = next
    end = line.endsWith('\r') ? next - 1 : next
  }
  return end
}

// The start of what belongs to a property of a block map: its line, and
// the comment lines directly above it with no indentation. A comment
// block on the first line of the text belongs to the text.
function ownStart(text: string, pair: KeySpan) {
  const keyLine = text.lastIndexOf('\n', pair.keyRange[0] - 1) + 1
  let start = keyLine
  while (start > 0) {
    const prev = text.lastIndexOf('\n', start - 2) + 1
    const line = text.slice(prev, start - 1).replace(/\r$/, '')
    if (!isCommentLine(line) || /^\s/.test(line)) break
    start = prev
  }
  return start === 0 ? keyLine : start
}

// The count of the comment lines of the block on the first line.
function headerSize(lines: string[]) {
  let size = 0
  while (size < lines.length && isCommentLine(lines[size]!)) size++
  return size
}

// Whether the lines from `at` are comment lines with no indent directly
// above a key.
function ownedAt(lines: string[], at: number) {
  let i = at
  while (i < lines.length && isCommentLine(lines[i]!) && !/^\s/.test(lines[i]!))
    i++
  return (
    i > at &&
    i < lines.length &&
    lines[i]!.trim() !== '' &&
    !isCommentLine(lines[i]!)
  )
}

// The rule of the block on the first line, apart from the writer: when
// a change puts the comments of a key directly after it, where a line
// that is not blank was, one line break goes between them.
function apartFromHeader(text: string, result: string) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const before = linesOf(text)
  const size = headerSize(before)
  if (size === 0 || size >= before.length || before[size]!.trim() === '')
    return result
  const after = linesOf(result)
  if (!ownedAt(after, size)) return result
  after.splice(size, 0, '')
  return after.join(eol) + (result.endsWith('\n') ? eol : '')
}

// Whether `next` has the line break of the rule of the block on the
// first line, which `text` does not have.
function headerBreak(text: string, next: string) {
  const before = linesOf(text)
  const after = linesOf(next)
  const size = headerSize(before)
  return (
    size > 0 &&
    size < before.length &&
    before[size]!.trim() !== '' &&
    after[size] === '' &&
    ownedAt(after, size + 1)
  )
}

// Whether `next` is `text` with one blank line more, directly after the
// block on the first line.
function onlyHeaderBreak(text: string, next: string) {
  const before = linesOf(text)
  const after = linesOf(next)
  const size = headerSize(before)
  if (size === 0 || after[size] !== '') return false
  after.splice(size, 1)
  return after.join('\n') === before.join('\n')
}

// The text after a property of a block map goes, by the rules of the
// lines, found on whole lines apart from the writer.
function expectedRemoval(text: string, pair: KeySpan) {
  return apartFromHeader(text, removedLines(text, pair))
}

function removedLines(text: string, pair: KeySpan) {
  // Each line with its line break.
  const lines = text.split(/(?<=\n)/)
  const starts: number[] = []
  let pos = 0
  for (const line of lines) {
    starts.push(pos)
    pos += line.length
  }
  const lineOf = (at: number) => {
    let index = 0
    while (index + 1 < starts.length && starts[index + 1]! <= at) index++
    return index
  }
  const blank = (i: number) => lines[i]!.trim() === ''
  const first = lineOf(ownStart(text, pair))
  const last = lineOf(Math.max(pair.keyRange[0], ownEnd(text, pair) - 1))
  let before = first
  while (before > 0 && blank(before - 1)) before--
  let after = last + 1
  while (after < lines.length && blank(after)) after++
  const nothingBefore = lines.slice(0, first).every((_, i) => blank(i))
  const nothingAfter = after === lines.length
  const keep = (from: number, to: number) =>
    [...lines.slice(0, from), ...lines.slice(to)].join('')
  if (nothingBefore && nothingAfter) return ''
  if (nothingAfter) {
    const result = keep(before, last + 1)
    // The last line has no line break: the one before it goes.
    if (lines[last]!.endsWith('\n') || before === 0) return result
    return result.replace(/\r?\n$/, '')
  }
  if (nothingBefore || (before < first && after > last + 1))
    return keep(first, after)
  return keep(first, last + 1)
}

// Whether two values of a YAML reader are the same. A date is apart from
// a string with the same text.
function sameJs(a: unknown, b: unknown) {
  const text = (value: unknown) =>
    JSON.stringify(value, function (this: Record<string, unknown>, key) {
      const raw = this[key]
      if (raw instanceof Date) return `date:${raw.toISOString()}`
      if (typeof raw === 'string') return `string:${raw}`
      return raw
    })
  return text(a) === text(b)
}

// The keys and values of a text as a YAML 1.1 reader, such as Psych,
// reads them, or `null` when it cannot read the text.
function read11(text: string): Map<unknown, unknown> | null {
  const doc = parseDocument(text, { version: '1.1', uniqueKeys: false })
  if (doc.errors.length > 0) return null
  const js: unknown = doc.toJS({ mapAsMap: true })
  return js instanceof Map ? js : new Map()
}

// Whether a YAML 1.1 reader gives a value of the type of a property.
// A datetime with no seconds is a string in YAML 1.1.
function agrees11(value: unknown, property: Property): boolean {
  const scalar = (item: ListItem, v: unknown) =>
    item.kind === 'string'
      ? v === item.text
      : item.kind === 'number'
        ? typeof v === 'number'
        : item.kind === 'boolean'
          ? typeof v === 'boolean'
          : v === null
  switch (property.type) {
    case 'text':
      return value === property.value
    case 'number':
      return typeof value === 'number'
    case 'checkbox':
      return value === property.value
    case 'date':
      return value instanceof Date
    case 'datetime':
      return value instanceof Date || value === property.value
    case 'list':
      return (
        Array.isArray(value) &&
        value.length === property.value.length &&
        property.value.every((item, i) => scalar(item, value[i]))
      )
  }
}

// The count of plain scalars with a `:` in a flow collection. YAML 1.1
// readers do not read them.
function plainColonsInFlow(text: string) {
  let count = 0
  visit(parseDocument(text, { keepSourceTokens: true }), {
    Scalar(_, node, path) {
      const inFlow = path.some((n) => (isMap(n) || isSeq(n)) && n.flow)
      if (node.type === 'PLAIN' && String(node.source).includes(':') && inFlow)
        count++
    },
  })
  return count
}

const markerLines = (text: string) =>
  text.split('\n').filter((line) => /^(?:---|\.\.\.)/.test(line)).length

const emptyOf = (key: string, type: PropertyType): Property =>
  type === 'checkbox'
    ? { key, type, value: false }
    : type === 'list'
      ? { key, type, value: [] }
      : { key, type: 'text', value: null, text: '', multiline: false }

// A value edit that sets a value for each type.
const valueEdit = (key: string, type: PropertyType): PropertyEdit => {
  switch (type) {
    case 'text':
      return { kind: 'text', key, text: 'value' }
    case 'number':
      return { kind: 'number', key, text: '5' }
    case 'checkbox':
      return { kind: 'checkbox', key, checked: true }
    case 'date':
      return { kind: 'date', key, text: '2027-01-02' }
    case 'datetime':
      return { kind: 'datetime', key, text: '2027-01-02T03:04' }
    case 'list':
      return { kind: 'addItem', key, text: 'item' }
  }
}

function propertiesOf(text: string) {
  const read = readProperties(text)
  if (read.kind !== 'properties') throw new Error(read.reason)
  return read.properties
}

function runStructure() {
  const failures: string[] = []
  let cases = 0
  for (const [name, text] of Object.entries({
    ...corpus,
    empty: '',
    comments_only: '# only a comment\n',
    empty_flow: '{}',
    empty_flow_lines: '{\n}',
    blank_ends: '\n\ntitle: a\n\n# about b\nb: 1\n\n',
    indented: [
      '# Notes for the page',
      'title: Hello',
      '  # more about title',
      '# above count',
      'count: 1   # end',
      '    # deep',
      'tags:',
      '  - a',
      '  # in list',
      '  - b',
      '',
      '# about last',
      'last: x',
      '  # after last',
    ].join('\n'),
  })) {
    const properties = propertiesOf(text)
    const { flow, pairs } = pairsOf(text)
    const before11 = read11(text)!
    // `target` is the key of the property that the change gives, and
    // `was` its key before. `exact` is the whole text to expect.
    const check = (
      label: string,
      edit: PropertyEdit,
      bounds: [number, number],
      expected: Property[],
      options: {
        compare?: (a: Property, b: Property, i: number) => boolean
        unchanged?: boolean
        refused?: boolean
        failed?: boolean
        target?: string
        was?: string
        exact?: string
      } = {}
    ): string | null => {
      const { compare = same, unchanged = false } = options
      cases++
      const fail = (why: string) => {
        failures.push(`${name} ${label}: ${why}`)
        return null
      }
      const result = writeProperty(text, edit)
      if (options.failed)
        return result.kind === 'failed'
          ? null
          : fail(`not failed: ${result.kind}`)
      if (result.kind === 'unchanged' && unchanged) return null
      if (options.refused && result.kind === 'invalid') {
        if (result.reason !== 'flow') return fail(`invalid: ${result.reason}`)
        return null
      }
      if (result.kind !== 'write') return fail(result.kind)
      const next = result.text
      const { from, to } = result
      // The result tells the range that changed. Check that it does.
      if (
        next.slice(0, from) !== text.slice(0, from) ||
        next.slice(next.length - (text.length - to)) !== text.slice(to)
      )
        return fail('changed out of its range')
      if (from < bounds[0] || to > bounds[1])
        return fail(`changed out of [${bounds}]: [${from}, ${to}]`)
      const read = readProperties(next)
      if (read.kind !== 'properties') return fail(`source: ${read.reason}`)
      if (
        read.properties.length !== expected.length ||
        !read.properties.every((p, i) => compare(p, expected[i]!, i))
      )
        return fail(`reads back wrong: ${JSON.stringify(next)}`)
      // The line breaks stay the ones of the text.
      if (text.includes('\r\n') && /[^\r]\n/.test(next))
        return fail('line breaks')
      if (options.exact != null && next !== options.exact)
        return fail(
          `not the expected text: ${JSON.stringify(next)}, expected ${JSON.stringify(options.exact)}`
        )
      // No new line ends the frontmatter for some tools.
      if (markerLines(next) > markerLines(text))
        return fail(`a line starts with --- or ...: ${JSON.stringify(next)}`)
      if (plainColonsInFlow(next) > plainColonsInFlow(text))
        return fail(`a plain : in a flow context: ${JSON.stringify(next)}`)
      // A YAML 1.1 reader reads the other values as before, and the value
      // of the change with its type. A key that it read as another type
      // before, such as `n`, is not checked.
      const after11 = read11(next)
      if (!after11) return fail(`YAML 1.1 cannot read ${JSON.stringify(next)}`)
      if (after11.size - before11.size !== expected.length - properties.length)
        return fail(`YAML 1.1 keys: ${JSON.stringify(next)}`)
      for (const property of read.properties) {
        const { key } = property
        const target = key === options.target
        // The key of the property in the text before, if it was there.
        const old = target
          ? (options.was ??
            (properties.some((p) => p.key === key) ? key : null))
          : key
        const known = old != null && before11.has(old)
        if (!known && (!target || old === key)) continue
        if (!after11.has(key))
          return fail(`YAML 1.1 key ${JSON.stringify(key)}`)
        const value = after11.get(key)
        const ok =
          !target || (options.was != null && known)
            ? sameJs(value, before11.get(old))
            : agrees11(value, property)
        if (!ok)
          return fail(
            `YAML 1.1 reads ${JSON.stringify(key)} as ${String(value)}: ${JSON.stringify(next)}`
          )
      }
      return next
    }

    // Add a property of each type.
    const last = pairs.at(-1)
    for (const type of TYPES)
      for (const key of ['added', ...names]) {
        const at = flow
          ? last
            ? last.end
            : text.indexOf('{') + 1
          : last
            ? ownEnd(text, last)
            : text.trimEnd().length
        const edit: PropertyEdit = { kind: 'addProperty', key, type }
        const next = check(
          `add ${type} ${JSON.stringify(key)}`,
          edit,
          [at, at],
          [...properties, emptyOf(key, type)],
          { target: key }
        )
        if (next == null) continue
        // A plain key is a string in YAML 1.1 too.
        const inserted = next.slice(at, at + next.length - text.length)
        if (inserted.trimStart().startsWith(key) && typedInYaml11(key))
          failures.push(`${name} add ${key}: a plain key that YAML 1.1 types`)
        const again = writeProperty(next, edit)
        if (again.kind !== 'invalid')
          failures.push(`${name} add ${key} again: ${again.kind}`)
      }

    pairs.forEach((pair, index) => {
      const property = properties[index]!
      const { key } = property
      const next = pairs[index + 1]
      const prev = pairs[index - 1]

      // Remove it.
      const bounds: [number, number] = flow
        ? [prev ? prev.end : 0, next ? next.keyRange[0] : text.length]
        : [
            prev ? ownEnd(text, prev) : 0,
            next ? ownStart(text, next) : text.length,
          ]
      const removed = check(
        `remove ${key}`,
        { kind: 'removeProperty', key },
        bounds,
        properties.filter((_, i) => i !== index),
        { exact: flow ? undefined : expectedRemoval(text, pair) }
      )
      if (removed != null) {
        const again = writeProperty(removed, { kind: 'removeProperty', key })
        if (again.kind !== 'stale')
          failures.push(`${name} remove ${key} again: ${again.kind}`)
      }

      // Rename it. Only the source of the key changes.
      for (const newName of names) {
        if (properties.some((p) => p.key === newName)) continue
        const edit: PropertyEdit = { kind: 'rename', key, name: newName }
        const renamed = check(
          `rename ${key} ${JSON.stringify(newName)}`,
          edit,
          pair.keyRange,
          properties.map((p, i) => (i === index ? { ...p, key: newName } : p)),
          { target: newName, was: key }
        )
        if (renamed == null) continue
        const source = renamed.slice(
          pair.keyRange[0],
          pair.keyRange[1] + renamed.length - text.length
        )
        if (source === newName && typedInYaml11(newName))
          failures.push(
            `${name} rename ${newName}: a plain key that YAML 1.1 types`
          )
        const again = writeProperty(renamed, edit)
        if (again.kind !== 'stale')
          failures.push(`${name} rename ${newName} again: ${again.kind}`)
        const same = writeProperty(renamed, {
          kind: 'rename',
          key: newName,
          name: newName,
        })
        if (same.kind !== 'unchanged')
          failures.push(`${name} rename ${newName} to itself: ${same.kind}`)
      }

      // Change its type. A value that does not convert is empty: `null`
      // for a number, a date and a datetime.
      for (const type of TYPES) {
        if (type === property.type) continue
        const edit: PropertyEdit = { kind: 'changeType', key, type }
        // A block scalar ends after its last line break.
        const end = flow ? pair.end : Math.max(ownEnd(text, pair), pair.end)
        // A value has no place for the comments in the lines of a list.
        const comments =
          property.type === 'list' &&
          /(?:^|\s)#/m.test(
            text.slice(lineEnd(text, pair.keyRange[1]), lineEnd(text, pair.end))
          )
        const changed = check(
          `type ${key} ${type}`,
          edit,
          [pair.keyRange[1], end],
          properties,
          {
            compare: (p, b, i) => {
              if (i !== index) return same(p, b)
              if (p.key !== key) return false
              return (
                p.type === type ||
                (p.type === 'text' &&
                  p.value === null &&
                  ['number', 'date', 'datetime'].includes(type))
              )
            },
            // An empty value stays empty as a number, a date or a datetime.
            unchanged:
              property.type === 'text' &&
              property.value === null &&
              ['number', 'date', 'datetime'].includes(type),
            // A flow map cannot have a datetime.
            refused: flow && type === 'datetime',
            failed: comments,
            target: key,
          }
        )
        if (changed == null) {
          // The value can be the same already, such as `null` as a number.
          continue
        }
        const read = propertiesOf(changed)[index]!
        if (read.type === 'number') {
          const source = changed
            .slice(pair.keyRange[1])
            .split('\n')[0]!
            .replace(/^[:\s]+/, '')
            .replace(/\s*(#.*)?\r?$/, '')
          if (!YAML_11_NUMBER.test(source))
            failures.push(`${name} type ${key} number: ${source}`)
        }
        const again = writeProperty(changed, edit)
        if (again.kind !== 'unchanged')
          failures.push(`${name} type ${key} ${type} again: ${again.kind}`)
      }
    })

    // A sequence of changes on a new property gives the text back.
    for (const type of TYPES) {
      // A flow map cannot have a datetime: the value stays empty.
      const refuse = flow && type === 'datetime'
      if (refuse) {
        cases++
        const added = writeProperty(text, {
          kind: 'addProperty',
          key: 'seq',
          type,
        })
        const refused =
          added.kind === 'write'
            ? writeProperty(added.text, valueEdit('seq', type))
            : added
        if (refused.kind !== 'invalid')
          failures.push(`${name} datetime in a flow map: ${refused.kind}`)
      }
      const value = refuse ? [] : [valueEdit('seq', type)]
      const steps: PropertyEdit[] = [
        { kind: 'addProperty', key: 'seq', type },
        ...value,
        { kind: 'rename', key: 'seq', name: 'renamed seq' },
        {
          kind: 'changeType',
          key: 'renamed seq',
          type: type === 'text' ? 'list' : 'text',
        },
        { kind: 'removeProperty', key: 'renamed seq' },
      ]
      let current = text
      for (const step of steps) {
        const result = writeProperty(current, step)
        // An empty value that becomes a text is no change.
        if (result.kind === 'unchanged' && refuse) continue
        if (result.kind !== 'write') {
          failures.push(`${name} sequence ${type} ${step.kind}: ${result.kind}`)
          break
        }
        current = result.text
      }
      if (current !== text)
        failures.push(`${name} sequence ${type}: ${JSON.stringify(current)}`)
    }
  }
  return { cases, failures }
}

describe('the corpus: whole properties', () => {
  // More than 2000 cases: a slow machine needs more than the default
  // time.
  test('adds, removes, renames and changes types exactly', () => {
    const { cases, failures } = runStructure()
    expect(cases).toBeGreaterThan(2000)
    expect(failures).toEqual([])
  }, 30_000)
})

// Moves. Each property of each text goes to each place. The text to
// expect is found on whole lines, apart from the writer, by the rules of
// `lines.ts`.

const moveTexts: Record<string, string> = {
  ...corpus,
  blank_ends: '\n\ntitle: a\n\n# about b\nb: 1\n\n',
  groups: 'a: 1\nb: 2\n\nc: 3\nd: 4\n\n# loose\n\ne: 5\n',
  groups_crlf: 'a: 1\r\n\r\nb: 2\r\nc: 3\r\n\r\n\r\nd: 4',
  header: [
    '# About the page',
    '# More',
    'a: 1',
    '# about b',
    'b: 2',
    'c: 3 # end',
    '  # deep in c',
    '',
    '# trailing',
    '',
  ].join('\n'),
  header_apart: '# Header\n\na: 1\nb: 2\n\nc: 3',
  comments_above: 'a: 1\n# about b\nb: 2\n# about c\n# more\nc: 3',
  indented: [
    '# Notes for the page',
    'title: Hello',
    '  # more about title',
    '# above count',
    'count: 1   # end',
    '    # deep',
    'tags:',
    '  - a',
    '  # in list',
    '  - b',
    '',
    '# about last',
    'last: x',
    '  # after last',
  ].join('\n'),
  blocks: 'a: |\n  one\n  two\nb: >-\n  folded\n  text\nc: 1\n',
  no_final_break: 'a: 1\nb: 2\nc: 3',
  single: 'only: 1\n',
  flow_lines: '{\n  a: 1,\n  b: [x, y],\n  c\n}',
  flow_trailing_comma: '{a: 1, b: 2,}',
}

// Texts with a block scalar that keeps its line breaks. The value of
// the block decides where the blank lines go, so the text to expect is
// written out for each move.
const keepTexts: Record<string, Record<string, string>> = {
  'a: |+\n  keep\n\nb: 1\nc: 2\n': {
    'a 1': 'b: 1\na: |+\n  keep\n\nc: 2\n',
    'a 2': 'b: 1\nc: 2\na: |+\n  keep\n\n',
    'b 0': 'b: 1\na: |+\n  keep\n\nc: 2\n',
    'b 2': 'a: |+\n  keep\n\nc: 2\nb: 1\n',
    'c 0': 'c: 2\na: |+\n  keep\n\nb: 1\n',
    'c 1': 'a: |+\n  keep\n\nc: 2\nb: 1\n',
  },
  'a: 1\nb: >+\n  folded\n\n\nc: 2': {
    'a 1': 'b: >+\n  folded\n\n\na: 1\nc: 2',
    'a 2': 'b: >+\n  folded\n\n\nc: 2\na: 1',
    'b 0': 'b: >+\n  folded\n\n\na: 1\nc: 2',
    // The block cannot be the last value of a text with no line break
    // at its end.
    'b 2': '<failed>',
    'c 0': '<failed>',
    'c 1': '<failed>',
  },
  // Blank lines at the end of the text would join the value of the block
  // when it is the last value.
  'a: |+\n  x\nb: 1\n\n': {
    'a 1': '<failed>',
    'b 0': '<failed>',
  },
}

// The lines of a text, without their line breaks. A line break at the
// end of the text does not start a line.
function linesOf(text: string) {
  const lines = text.split(/\r?\n/)
  if (text.endsWith('\n')) lines.pop()
  return lines
}

// The index of the line of a position.
const lineIndex = (text: string, pos: number) =>
  text.slice(0, pos).split('\n').length - 1

// The first and the last line that belong to a property of a block map.
function spanOf(text: string, pair: KeySpan): [number, number] {
  return [
    lineIndex(text, ownStart(text, pair)),
    lineIndex(text, Math.max(pair.keyRange[0], ownEnd(text, pair))),
  ]
}

// The text after a property of a block map moves from `from` to `to`, on
// whole lines: the lines go as for a removal, and come back directly
// after the property before the new place when it moves down, or
// directly before the property after it when it moves up.
function expectedMove(
  text: string,
  pairs: KeySpan[],
  from: number,
  to: number
) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = linesOf(text)
  const blank = (i: number) => lines[i]!.trim() === ''
  const spans = pairs.map((pair) => spanOf(text, pair))
  const [first, last] = spans[from]!
  let before = first
  while (before > 0 && blank(before - 1)) before--
  let after = last + 1
  while (after < lines.length && blank(after)) after++
  const nothingBefore = lines.slice(0, first).every((_, i) => blank(i))
  const nothingAfter = after === lines.length
  // The lines that go, from `start` to before `end`.
  let [start, end] = [first, last + 1]
  if (nothingAfter) start = before
  else if (nothingBefore || (before < first && after > last + 1)) end = after
  const moved = lines.slice(first, last + 1)
  const rest = [...lines.slice(0, start), ...lines.slice(end)]
  const at = (i: number) => (i < start ? i : i - (end - start))
  const others = spans.filter((_, i) => i !== from)
  const place = to > from ? at(others[to - 1]![1]) + 1 : at(others[to]![0])
  rest.splice(place, 0, ...moved)
  return apartFromHeader(
    text,
    rest.join(eol) + (text.endsWith('\n') ? eol : '')
  )
}

// The lines that belong to each key of a block map.
function ownLines(text: string) {
  const lines = linesOf(text)
  const { pairs } = pairsOf(text)
  return new Map(
    pairs.map((pair) => {
      const [first, last] = spanOf(text, pair)
      return [pair.key, lines.slice(first, last + 1).join('\n')]
    })
  )
}

// The lines that are not blank, sorted. In a flow map, the pairs move
// in their lines: the sources of the pairs, sorted, and the text around
// them.
function solidLines(text: string) {
  const { flow, pairs } = pairsOf(text)
  if (!flow)
    return linesOf(text)
      .filter((line) => line.trim() !== '')
      .sort()
  let around = text
  for (const pair of pairs.slice().reverse())
    around = around.slice(0, pair.keyRange[0]) + '\0' + around.slice(pair.end)
  return [
    around,
    ...pairs.map((pair) => text.slice(pair.keyRange[0], pair.end)).sort(),
  ]
}
const blankCount = (text: string) =>
  linesOf(text).filter((line) => line.trim() === '').length

const move = (text: string, key: string, index: number) => {
  const result = writeProperty(text, { kind: 'move', key, index })
  return result.kind === 'write' ? result.text : `<${result.kind}>`
}

interface MoveRun {
  cases: number
  failures: string[]
  // The moves whose move back does not give the text, with why.
  oneWay: string[]
}

function runMoves(): MoveRun {
  const failures: string[] = []
  const oneWay: string[] = []
  let cases = 0
  for (const [name, text] of Object.entries(moveTexts)) {
    const properties = propertiesOf(text)
    const { flow, pairs } = pairsOf(text)
    const keys = properties.map((property) => property.key)
    const spans = flow ? [] : pairs.map((pair) => spanOf(text, pair))
    const owned = flow ? null : ownLines(text)
    properties.forEach((property, from) => {
      for (let to = 0; to < properties.length; to++) {
        cases++
        const label = `${name} ${property.key} ${from}→${to}`
        const fail = (why: string) => failures.push(`${label}: ${why}`)
        const result = writeProperty(text, {
          kind: 'move',
          key: property.key,
          index: to,
        })
        if (to === from) {
          if (result.kind !== 'unchanged') fail(result.kind)
          continue
        }
        if (result.kind !== 'write') {
          fail(result.kind)
          continue
        }
        const next = result.text
        const { from: start, to: end } = result
        if (
          next.slice(0, start) !== text.slice(0, start) ||
          next.slice(next.length - (text.length - end)) !== text.slice(end)
        ) {
          fail('changed out of its range')
          continue
        }
        // The order and the values.
        const order = keys.slice()
        order.splice(to, 0, ...order.splice(from, 1))
        const read = propertiesOf(next)
        if (read.map((p) => p.key).join('\n') !== order.join('\n')) {
          fail(`order: ${JSON.stringify(next)}`)
          continue
        }
        if (!read.every((p) => same(p, properties[keys.indexOf(p.key)]!))) {
          fail(`values: ${JSON.stringify(next)}`)
          continue
        }
        // The exact bytes.
        if (!flow) {
          const expected = expectedMove(text, pairs, from, to)
          if (next !== expected) {
            fail(
              `not the expected text: ${JSON.stringify(next)}, expected ${JSON.stringify(expected)}`
            )
            continue
          }
        }
        // The lines that are not blank stay, and no blank line is new.
        if (solidLines(next).join('\n') !== solidLines(text).join('\n'))
          fail('the lines that are not blank changed')
        const added = headerBreak(text, next) ? 1 : 0
        if (blankCount(next) > blankCount(text) + added)
          fail('a new blank line')
        if (text.endsWith('\n') !== next.endsWith('\n'))
          fail('the line break at the end')
        if (text.includes('\r\n') && /(^|[^\r])\n/.test(next))
          fail('line breaks')

        // The comments go with their property. With no block on the
        // first line, the comments of the key that comes first make that
        // block: they belong to the text then.
        const comesFirst =
          headerSize(linesOf(text)) === 0 && headerSize(linesOf(next)) > 0
        if (owned) {
          const ownership = ownLines(next)
          const changed = keys.filter((key) => {
            let lines = owned.get(key)!
            if (comesFirst && key === order[0])
              lines = lines.replace(/^(#[^\n]*\n)+/, '')
            return ownership.get(key) !== lines
          })
          if (changed.length > 0)
            fail(`the lines of ${changed.join(', ')}: ${JSON.stringify(next)}`)
        }

        // A move back.
        const back = writeProperty(next, {
          kind: 'move',
          key: property.key,
          index: from,
        })
        if (back.kind !== 'write') {
          fail(`back: ${back.kind}`)
          continue
        }
        if (back.text === text) continue
        if (flow) {
          fail(`back: ${JSON.stringify(back.text)}`)
          continue
        }
        // The move back follows the rules too.
        const exact = expectedMove(next, pairsOf(next).pairs, to, from)
        if (back.text !== exact) {
          fail(
            `back: ${JSON.stringify(back.text)}, expected ${JSON.stringify(exact)}`
          )
          continue
        }
        // Why it does not give the text: the groups of blank lines, or
        // comments of no key, directly above and below the property, a
        // comment block that came to the first line, or the line break
        // after the block on the first line.
        const [first, last] = spans[from] ?? [0, 0]
        const above = from > 0 && first - spans[from - 1]![1] > 1
        const below = from < spans.length - 1 && spans[from + 1]![0] - last > 1
        const crossed = (to < from && above) || (to > from && below)
        if (crossed) oneWay.push(`${label}: passed a group`)
        else if (comesFirst) oneWay.push(`${label}: a comment came first`)
        else if (onlyHeaderBreak(text, back.text))
          oneWay.push(`${label}: a line break after the first block`)
        else fail(`back: ${JSON.stringify(back.text)}`)
      }
    })
  }

  // The texts with a block that keeps its line breaks.
  for (const [text, moves] of Object.entries(keepTexts)) {
    for (const [name, expected] of Object.entries(moves)) {
      cases++
      const [key, index] = name.split(' ')
      const next = move(text, key!, Number(index))
      if (next !== expected)
        failures.push(
          `${JSON.stringify(text)} ${name}: ${JSON.stringify(next)}, expected ${JSON.stringify(expected)}`
        )
    }
  }
  return { cases, failures, oneWay }
}

describe('the corpus: moves', () => {
  test('moves each property to each place exactly', () => {
    const { cases, failures, oneWay } = runMoves()
    expect(cases).toBeGreaterThan(400)
    expect(failures).toEqual([])
    // The moves whose move back cannot give the text, by the rules in
    // `lines.ts`: the property passed a group of blank lines next to it,
    // a comment block came to the first line of a text with no block
    // there, or a line break went after the block on the first line.
    expect(oneWay).toEqual([
      'astro author 3→4: passed a group',
      'astro author 3→5: passed a group',
      'astro heroImage 4→0: passed a group',
      'astro heroImage 4→1: passed a group',
      'astro heroImage 4→2: passed a group',
      'astro heroImage 4→3: passed a group',
      'blank_ends title 0→1: passed a group',
      'blank_ends b 1→0: passed a group',
      'groups b 1→2: passed a group',
      'groups b 1→3: passed a group',
      'groups b 1→4: passed a group',
      'groups c 2→0: passed a group',
      'groups c 2→1: passed a group',
      'groups d 3→4: passed a group',
      'groups e 4→0: passed a group',
      'groups e 4→1: passed a group',
      'groups e 4→2: passed a group',
      'groups e 4→3: passed a group',
      'groups_crlf a 0→1: passed a group',
      'groups_crlf a 0→2: passed a group',
      'groups_crlf a 0→3: passed a group',
      'groups_crlf b 1→0: passed a group',
      'groups_crlf c 2→3: passed a group',
      'groups_crlf d 3→0: passed a group',
      'groups_crlf d 3→1: passed a group',
      'groups_crlf d 3→2: passed a group',
      'header a 0→1: a line break after the first block',
      'header a 0→2: a line break after the first block',
      'header b 1→0: a line break after the first block',
      'header_apart b 1→2: passed a group',
      'header_apart c 2→0: passed a group',
      'header_apart c 2→1: passed a group',
      'comments_above a 0→1: a comment came first',
      'comments_above a 0→2: a comment came first',
      'comments_above b 1→0: a comment came first',
      'comments_above c 2→0: a comment came first',
      'indented title 0→1: a line break after the first block',
      'indented title 0→2: a line break after the first block',
      'indented title 0→3: a line break after the first block',
      'indented count 1→0: a line break after the first block',
      'indented tags 2→3: passed a group',
      'indented last 3→0: passed a group',
      'indented last 3→1: passed a group',
      'indented last 3→2: passed a group',
    ])
  })

  test('keeps the lines through a sequence of moves', () => {
    // A small random generator with a seed, so that a failure repeats.
    let seed = 20261223
    const random = (n: number) => {
      // The multiply stays in 32 bits, and the high bits give the draw: the
      // low bits of such a generator have a short period.
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      return (seed >>> 16) % n
    }
    const failures: string[] = []
    for (const [name, text] of Object.entries({
      ...moveTexts,
      ...Object.fromEntries(
        Object.keys(keepTexts).map((t, i) => [`keep${i}`, t])
      ),
    })) {
      const properties = propertiesOf(text)
      if (properties.length < 2) continue
      let current = text
      let blanks = blankCount(text)
      for (let step = 0; step < 60; step++) {
        const keys = propertiesOf(current).map((p) => p.key)
        const key = keys[random(keys.length)]!
        const index = random(keys.length)
        const result = writeProperty(current, { kind: 'move', key, index })
        if (result.kind === 'unchanged') continue
        // A block that keeps its line breaks cannot end a text with no
        // line break.
        if (result.kind === 'failed' && name.startsWith('keep')) continue
        if (result.kind !== 'write') {
          failures.push(`${name} step ${step}: ${result.kind}`)
          break
        }
        const previous = current
        current = result.text
        const read = propertiesOf(current)
        if (
          read.length !== properties.length ||
          !read.every((p) =>
            properties.some((q) => q.key === p.key && same(p, q))
          )
        )
          failures.push(`${name} step ${step}: values`)
        if (solidLines(current).join('\n') !== solidLines(text).join('\n'))
          failures.push(`${name} step ${step}: lines`)
        const added = headerBreak(previous, current) ? 1 : 0
        if (blankCount(current) > blanks + added)
          failures.push(`${name} step ${step}: a new blank line`)
        blanks = blankCount(current)
        if (current.endsWith('\n') !== text.endsWith('\n'))
          failures.push(`${name} step ${step}: the end`)
      }
    }
    expect(failures).toEqual([])
  })
})
