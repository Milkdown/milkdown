import type { Node } from '@milkdown/prose/model'
import type { MarkdownSource } from '@milkdown/transformer'

import { describe, expect, it } from 'vitest'

import { ParsedSources } from './parsed-sources'

// A document with top-level nodes, as far as the sources look at it.
function docOf(...children: Node[]) {
  return {
    forEach: (fn: (node: Node) => void) => children.forEach(fn),
  } as unknown as Node
}
const node = () => ({}) as unknown as Node
const sourceOf = (doc: Node, source: string) =>
  ({ source, doc, blocks: null, detached: [] }) as MarkdownSource

describe('ParsedSources', () => {
  it('knows the source of a document and of each of its nodes', () => {
    const sources = new ParsedSources()
    const [a, b] = [node(), node()]
    const source = sourceOf(docOf(a, b), 'text')

    sources.record(source)

    expect(sources.get(source.doc)).toBe(source)
    expect(sources.get(a)).toBe(source)
    expect(sources.get(b)).toBe(source)
    expect(sources.get(node())).toBeUndefined()
  })

  it('keeps the sources of two editors apart', () => {
    const [first, second] = [new ParsedSources(), new ParsedSources()]
    const source = sourceOf(docOf(node()), 'text')

    first.record(source)

    expect(first.get(source.doc)).toBe(source)
    expect(second.get(source.doc)).toBeUndefined()
  })

  it('makes the nodes of a document stand for another source, or for none', () => {
    const sources = new ParsedSources()
    const a = node()
    const doc = docOf(a)
    sources.record(sourceOf(doc, 'loaded'))

    const declared = sourceOf(docOf(node()), 'declared')
    sources.attach(doc, declared)
    expect(sources.get(a)).toBe(declared)
    expect(sources.get(doc)).toBe(declared)

    sources.attach(doc, null)
    expect(sources.get(a)).toBeUndefined()
    expect(sources.get(doc)).toBeUndefined()
  })

  it('has another revision whenever a node gets or loses a source', () => {
    const sources = new ParsedSources()
    const source = sourceOf(docOf(node()), 'text')
    const seen = [sources.revision]

    sources.record(source)
    seen.push(sources.revision)
    sources.attach(source.doc, null)
    seen.push(sources.revision)
    sources.clear()
    seen.push(sources.revision)

    expect(new Set(seen).size).toBe(seen.length)
    // Reading a source changes nothing.
    sources.get(source.doc)
    expect(sources.revision).toBe(seen.at(-1))
  })

  it('forgets every source', () => {
    const sources = new ParsedSources()
    const a = node()
    const source = sourceOf(docOf(a), 'text')
    sources.record(source)

    sources.clear()

    expect(sources.get(source.doc)).toBeUndefined()
    expect(sources.get(a)).toBeUndefined()
  })
})
