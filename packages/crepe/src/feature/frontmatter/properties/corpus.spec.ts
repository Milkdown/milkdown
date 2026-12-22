import { describe, expect, test } from 'vitest'
import { isMap, isScalar, isSeq, parseDocument, type Pair } from 'yaml'

import type { ListItem, Property, PropertyEdit } from './model'

import { readProperties, writeProperty } from './model'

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
function valueRegion(text: string, key: string): [number, number] {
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
    return [range[0], range[1]]
  }
  if (!isSeq(node)) throw new Error('not a list')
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
        const [from, to] = valueRegion(text, property.key)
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
        `${name} ${edit.kind} ${JSON.stringify('text' in edit ? edit.text : 'index' in edit ? edit.index : edit.checked)}: ${result}`
    )
    expect(failures).toEqual([])
  })
})
