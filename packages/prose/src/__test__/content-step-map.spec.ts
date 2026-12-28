import { describe, expect, it } from 'vitest'

import type { Node } from '../model'

import { Schema } from '../model'
import { contentStepMap } from '../toolkit/diff'
import { ReplaceStep } from '../transform'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*' },
    quote: { group: 'block', content: 'block+' },
    text: {},
  },
})

const p = (text: string) =>
  schema.node('paragraph', null, text ? [schema.text(text)] : [])
const quote = (...children: Node[]) => schema.node('quote', null, children)
const doc = (...children: Node[]) => schema.node('doc', null, children)

/// The replaces of the map: start, end of the old doc, end of the new doc.
function rangesOf(before: Node, after: Node) {
  const ranges: number[][] = []
  contentStepMap(before, after).forEach((start, end, _, newEnd) => {
    ranges.push([start, end, newEnd])
    // The replace gives the new doc.
    const step = new ReplaceStep(start, end, after.slice(start, newEnd))
    expect(step.apply(before).doc?.toJSON()).toEqual(after.toJSON())
  })
  return ranges
}

describe('contentStepMap', () => {
  it('is empty when the docs have the same content', () => {
    expect(rangesOf(doc(p('a'), p('b')), doc(p('a'), p('b')))).toEqual([])
  })

  it('gives the text that changed', () => {
    const before = doc(p('one'), p('two'), p('three'))
    const after = doc(p('one'), p('two!'), p('three'))
    expect(rangesOf(before, after)).toEqual([[9, 9, 10]])
    const map = contentStepMap(before, after)
    expect(map.map(2)).toBe(2)
    expect(map.map(12)).toBe(13)
  })

  it('puts a new block between two blocks and not in one of them', () => {
    const before = doc(p('one'), p('two'))
    expect(rangesOf(before, doc(p('new'), p('one'), p('two')))).toEqual([
      [0, 0, 5],
    ])
    expect(rangesOf(before, doc(p('one'), p('new'), p('two')))).toEqual([
      [5, 5, 10],
    ])
    expect(rangesOf(before, doc(p('one'), p('two'), p('new')))).toEqual([
      [10, 10, 15],
    ])
  })

  it('deletes a complete block', () => {
    const before = doc(p('one'), p('new'), p('two'))
    expect(rangesOf(before, doc(p('one'), p('two')))).toEqual([[5, 10, 5]])
  })

  it('handles a block that has the content of its neighbor', () => {
    const a = p('same')
    const b = p('same')
    expect(rangesOf(doc(a, b), doc(a, p('same'), b))).toHaveLength(1)
    expect(rangesOf(doc(a, p('same'), b), doc(a, b))).toHaveLength(1)
    expect(rangesOf(doc(p('')), doc(p(''), p('')))).toHaveLength(1)
  })

  it('handles repeated text', () => {
    expect(rangesOf(doc(p('aa')), doc(p('aaa')))).toHaveLength(1)
    expect(rangesOf(doc(p('aaa')), doc(p('a')))).toHaveLength(1)
  })

  it('uses a place outside the range to avoid', () => {
    const before = doc(p('one'), p('same'), p('two'))
    const after = doc(p('one'), p('same'), p('same'), p('two'))
    const startOf = (avoid?: { from: number; to: number }) => {
      let result = -1
      contentStepMap(before, after, { avoid }).forEach((start) => {
        result = start
      })
      return result
    }
    expect(startOf({ from: 5, to: 13 })).toBe(5)
    expect(startOf({ from: 0, to: 9 })).toBe(11)
    // Each place is in the range.
    expect(rangesOf(before, after)).toHaveLength(1)
    expect([5, 11]).toContain(startOf({ from: 0, to: 20 }))
  })

  it('handles a change of the depth', () => {
    const before = doc(p('a'), p('b'))
    expect(rangesOf(before, doc(quote(p('a')), p('b')))).toHaveLength(1)
    expect(rangesOf(before, doc(quote(p('a'), p('b'))))).toHaveLength(1)
    expect(rangesOf(doc(quote(p('a')), p('b')), before)).toHaveLength(1)
  })

  it('gives the new doc for each pair of small docs', () => {
    const blocks = [p(''), p('a'), p('aa'), p('b'), quote(p('a')), quote(p(''))]
    const docs = [
      ...blocks.map((a) => doc(a)),
      ...blocks.flatMap((a) => blocks.map((b) => doc(a, b))),
      ...blocks.flatMap((a) => blocks.map((b) => doc(a, quote(b, a), b))),
    ]
    for (const before of docs)
      for (const after of docs)
        expect(rangesOf(before, after)).toHaveLength(before.eq(after) ? 0 : 1)
  })
})
