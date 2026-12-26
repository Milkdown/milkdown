import type { Node } from '@milkdown/prose/model'

import { computeDocDiff } from '@milkdown/prose'
import { Schema } from '@milkdown/prose/model'
import { Transform } from '@milkdown/prose/transform'
import { describe, expect, it } from 'vitest'

import { isPlaceholderBlock } from '..'
import {
  settleTrailingPlaceholder,
  trailingEmptyBlockStart,
} from '../__internal__/trailing-placeholder'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    heading: { group: 'block', content: 'inline*' },
    text: { group: 'inline' },
  },
})

const t = (s: string) => schema.text(s)
const p = (...c: Node[]) => schema.node('paragraph', null, c)
const h = (...c: Node[]) => schema.node('heading', null, c)
const doc = (...c: Node[]) => schema.node('doc', null, c)

const diff = (a: Node, b: Node) =>
  settleTrailingPlaceholder(a, computeDocDiff(a, b))

const ranges = (a: Node, b: Node) =>
  diff(a, b).map((c) => [c.fromA, c.toA, c.fromB, c.toB])

/// Accept one pending change at a time, the same way the accept command
/// does, until no change is left. Return the final doc and the number of
/// accepts.
function acceptOneByOne(
  oldDoc: Node,
  newDoc: Node,
  pick: 'first' | 'last'
): { doc: Node; accepts: number } {
  let current = oldDoc
  for (let accepts = 0; accepts < 10; accepts++) {
    const changes = diff(current, newDoc)
    if (changes.length === 0) return { doc: current, accepts }
    const change = pick === 'first' ? changes[0]! : changes.at(-1)!
    current = new Transform(current).replace(
      change.fromA,
      change.toA,
      newDoc.slice(change.fromB, change.toB)
    ).doc
  }
  throw new Error('The review did not end after 10 accepts')
}

describe('trailingEmptyBlockStart', () => {
  it('returns the doc size when the doc has no trailing empty paragraph', () => {
    const d = doc(p(t('a')), h(t('b')))
    expect(trailingEmptyBlockStart(d)).toBe(d.content.size)
  })

  it('returns the start of the run of trailing empty paragraphs', () => {
    const d = doc(p(t('a')), p(), p())
    expect(trailingEmptyBlockStart(d)).toBe(3)
  })

  it('does not count a leaf node of the default type', () => {
    const leafSchema = new Schema({
      nodes: {
        doc: { content: 'block+' },
        embed: { group: 'block', attrs: { src: { default: '' } } },
        paragraph: { group: 'block', content: 'inline*' },
        text: { group: 'inline' },
      },
    })
    const embed = leafSchema.node('embed', { src: 'a.png' })
    const d = leafSchema.node('doc', null, [
      leafSchema.node('paragraph', null, [leafSchema.text('a')]),
      embed,
    ])
    expect(d.type.contentMatch.defaultType).toBe(embed.type)
    expect(trailingEmptyBlockStart(d)).toBe(d.content.size)
  })

  it('does not count an empty default block with other attributes', () => {
    const attrSchema = new Schema({
      nodes: {
        doc: { content: 'block+' },
        paragraph: {
          group: 'block',
          content: 'inline*',
          attrs: { id: { default: null } },
        },
        text: { group: 'inline' },
      },
    })
    const d = attrSchema.node('doc', null, [
      attrSchema.node('paragraph', null, [attrSchema.text('a')]),
      attrSchema.node('paragraph', { id: 'meta' }),
      attrSchema.node('paragraph'),
    ])
    // Only the last paragraph has default attributes.
    expect(trailingEmptyBlockStart(d)).toBe(d.content.size - 2)
  })

  it('does not count an empty block that is not the default type', () => {
    const d = doc(p(t('a')), h())
    expect(trailingEmptyBlockStart(d)).toBe(d.content.size)
  })
})

describe('settleTrailingPlaceholder', () => {
  it('drops the removal of a placeholder and anchors the insert before it', () => {
    const oldDoc = doc(p(t('Text.')), p())
    const newDoc = doc(p(t('Text.')), h(t('Heading')))
    expect(ranges(oldDoc, newDoc)).toEqual([[7, 7, 7, 16]])
  })

  it('keeps the changes when the diff matches the trailing empty paragraph', () => {
    const oldDoc = doc(p(t('Intro.')), p(), p(t('Body.')), p())
    const newDoc = doc(
      p(t('Intro.')),
      p(),
      p(t('Body.')),
      p(),
      p(t('New paragraph.'))
    )
    const end = oldDoc.content.size
    expect(ranges(oldDoc, newDoc)).toEqual([
      [end, end, end, newDoc.content.size],
    ])
  })

  it('trims a removal that also covers content before the placeholder', () => {
    const oldDoc = doc(p(t('a')), p(t('b')), p())
    const newDoc = doc(p(t('a')))
    expect(ranges(oldDoc, newDoc)).toEqual([[3, 6, 3, 3]])
  })

  it('does not change a diff when the doc has no trailing empty paragraph', () => {
    const oldDoc = doc(p(t('a')))
    const newDoc = doc(p(t('a')), p(t('b')))
    const raw = computeDocDiff(oldDoc, newDoc)
    expect(settleTrailingPlaceholder(oldDoc, raw)).toBe(raw)
  })
})

describe('accept changes one at a time', () => {
  const cases: Array<[string, Node, Node, Node]> = [
    [
      'adds a paragraph after a trailing empty line',
      doc(p(t('Intro.')), p(), p(t('Body.')), p()),
      doc(p(t('Intro.')), p(), p(t('Body.')), p(), p(t('New paragraph.'))),
      doc(p(t('Intro.')), p(), p(t('Body.')), p(), p(t('New paragraph.'))),
    ],
    [
      'replaces a placeholder with a heading',
      doc(p(t('Text.')), p()),
      doc(p(t('Text.')), h(t('Heading'))),
      doc(p(t('Text.')), h(t('Heading')), p()),
    ],
    [
      'fills a placeholder with a paragraph',
      doc(p(t('hello')), p()),
      doc(p(t('hello')), p(t('world'))),
      doc(p(t('hello')), p(t('world'))),
    ],
    [
      'adds a paragraph and a heading after a placeholder',
      doc(p(t('hello')), p()),
      doc(p(t('hello')), p(t('a')), h(t('b'))),
      doc(p(t('hello')), p(t('a')), h(t('b'))),
    ],
    [
      'edits text and adds a heading after a placeholder',
      doc(p(t('hello')), p()),
      doc(p(t('hallo')), h(t('world'))),
      doc(p(t('hallo')), h(t('world')), p()),
    ],
    [
      'keeps a trailing empty paragraph that both docs have',
      doc(p(t('hello')), p()),
      doc(p(t('hello')), h(t('world')), p()),
      doc(p(t('hello')), h(t('world')), p()),
    ],
  ]

  for (const [name, oldDoc, newDoc, expected] of cases) {
    for (const pick of ['first', 'last'] as const) {
      it(`${name} (${pick} change first)`, () => {
        const result = acceptOneByOne(oldDoc, newDoc, pick)
        expect(result.doc.toString()).toBe(expected.toString())
      })
    }
  }
})

describe('isPlaceholderBlock', () => {
  it('is true only for an empty block of the default type', () => {
    const d = doc(p(), h(), p(t('a')))
    expect(isPlaceholderBlock(d, d.child(0))).toBe(true)
    expect(isPlaceholderBlock(d, d.child(1))).toBe(false)
    expect(isPlaceholderBlock(d, d.child(2))).toBe(false)
  })
})
