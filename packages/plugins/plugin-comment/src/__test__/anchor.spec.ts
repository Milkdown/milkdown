import { describe, expect, it } from 'vitest'

import { createAnchor, resolveAnchor } from '../anchor'
import { createEditor, rangeOf } from './helpers'

describe('createAnchor', () => {
  it('keeps the text of the range and the text around it', async () => {
    const { view } = await createEditor('one two three')
    const anchor = createAnchor(view.state.doc, rangeOf(view, 'two'))
    expect(anchor).toEqual({
      type: 'text',
      from: 5,
      to: 8,
      quote: { exact: 'two', prefix: 'one ', suffix: ' three' },
    })
  })

  it('puts a line break between two blocks', async () => {
    const { view } = await createEditor('first\n\nsecond')
    const { doc } = view.state
    const from = rangeOf(view, 'rst').from
    const to = rangeOf(view, 'sec').to
    expect(createAnchor(doc, { from, to })?.quote).toEqual({
      exact: 'rst\nsec',
      prefix: 'fi',
      suffix: 'ond',
    })
  })

  it('makes a node anchor for a node with no text', async () => {
    const { view } = await createEditor('text\n\n---\n\nmore')
    const { doc } = view.state
    let range = { from: 0, to: 0 }
    doc.forEach((node, pos) => {
      if (node.type.name === 'hr')
        range = { from: pos, to: pos + node.nodeSize }
    })
    expect(createAnchor(doc, range)).toMatchObject({
      type: 'node',
      node: 'hr',
      // A line break is between the node and the text of each block
      // next to it.
      quote: { exact: '\uFFFC', prefix: 'text\n', suffix: '\nmore' },
    })
  })

  it('returns null for a range with no content', async () => {
    const { view } = await createEditor('text')
    const { doc } = view.state
    expect(createAnchor(doc, { from: 2, to: 2 })).toBeNull()
    expect(createAnchor(doc, { from: 3, to: 2 })).toBeNull()
    expect(createAnchor(doc, { from: 0, to: 999 })).toBeNull()
  })
})

describe('resolveAnchor', () => {
  it('uses the positions of the anchor when they have its content', async () => {
    const { view } = await createEditor('same same same')
    const { doc } = view.state
    const anchor = createAnchor(doc, { from: 6, to: 10 })!
    expect(resolveAnchor(doc, anchor)).toEqual({ from: 6, to: 10 })
  })

  it('finds the content at another position', async () => {
    const { view } = await createEditor('one two three')
    const anchor = createAnchor(view.state.doc, rangeOf(view, 'two'))!
    view.dispatch(view.state.tr.insertText('zero ', 1))
    expect(resolveAnchor(view.state.doc, anchor)).toEqual(rangeOf(view, 'two'))
  })

  it('uses the text around the content when it occurs more than one time', async () => {
    const { view } = await createEditor('a word b word c word d')
    const { doc } = view.state
    const second = { from: 10, to: 14 }
    expect(doc.textBetween(second.from, second.to)).toBe('word')
    const anchor = createAnchor(doc, second)!

    view.dispatch(view.state.tr.insertText('more text ', 1))
    const found = resolveAnchor(view.state.doc, anchor)
    expect(found).toEqual({ from: 20, to: 24 })
  })

  it('uses the nearest place when the text around it does not tell', async () => {
    const { view } = await createEditor('x\n\nx\n\nx')
    const { doc } = view.state
    const quote = { exact: 'x', prefix: '', suffix: '' }
    const anchor = { type: 'text' as const, from: 6, to: 6, quote }
    expect(resolveAnchor(doc, anchor)).toEqual({ from: 7, to: 8 })
    expect(resolveAnchor(doc, { ...anchor, from: 3, to: 3 })).toEqual({
      from: 4,
      to: 5,
    })
  })

  it('finds content that goes across two blocks', async () => {
    const { view } = await createEditor('first\n\nsecond')
    const from = rangeOf(view, 'rst').from
    const to = rangeOf(view, 'sec').to
    const anchor = createAnchor(view.state.doc, { from, to })!
    view.dispatch(view.state.tr.insertText('the ', 1))
    expect(resolveAnchor(view.state.doc, anchor)).toEqual({
      from: from + 4,
      to: to + 4,
    })
  })

  it('finds a node anchor again', async () => {
    const { view } = await createEditor('text\n\n---\n\nmore')
    let range = { from: 0, to: 0 }
    view.state.doc.forEach((node, pos) => {
      if (node.type.name === 'hr')
        range = { from: pos, to: pos + node.nodeSize }
    })
    const anchor = createAnchor(view.state.doc, range)!
    view.dispatch(view.state.tr.insertText('some ', 1))
    expect(resolveAnchor(view.state.doc, anchor)).toEqual({
      from: range.from + 5,
      to: range.to + 5,
    })
  })

  it('returns null for positions that are not positions of the document', async () => {
    const { view } = await createEditor('text\n\n---\n\nmore')
    const { doc } = view.state
    const quote = { exact: 'none', prefix: '', suffix: '' }
    for (const [from, to] of [
      [0.5, 1.5],
      [-1, 2],
      [1, 999],
      [Number.NaN, 2],
    ] as const) {
      expect(resolveAnchor(doc, { type: 'text', from, to, quote })).toBeNull()
      expect(
        resolveAnchor(doc, { type: 'node', node: 'hr', from, to, quote })
      ).toBeNull()
      expect(createAnchor(doc, { from, to })).toBeNull()
    }
  })

  it('finds the content after more than 200 other places with the same text', async () => {
    const { view } = await createEditor(`${'x '.repeat(201)}UNIQUE x ending`)
    const { doc } = view.state
    const from = doc.textContent.lastIndexOf('x') + 1
    const anchor = createAnchor(doc, { from, to: from + 1 })!
    expect(anchor.quote.prefix.endsWith('UNIQUE ')).toBe(true)

    view.dispatch(view.state.tr.insertText('lead ', 1))
    expect(resolveAnchor(view.state.doc, anchor)).toEqual({
      from: from + 5,
      to: from + 6,
    })
  })

  it('does not take a match that has a line break of the text index in it', async () => {
    const { view } = await createEditor('```\nx\na\n```')
    const block = view.state.doc.child(0)
    expect(block.type.name).toBe('code_block')
    expect(block.textContent).toBe('x\na')
    // The range `\na` in the code block.
    const anchor = createAnchor(view.state.doc, { from: 2, to: 4 })!
    expect(anchor.quote.exact).toBe('\na')

    const { schema } = view.state
    const paragraph = (text: string) =>
      schema.node('paragraph', null, [schema.text(text)])
    view.dispatch(view.state.tr.insert(0, [paragraph('x'), paragraph('a')]))
    // The two paragraphs have the text `x`, a line break of the index,
    // and `a`. The range of the thread is still in the code block.
    expect(resolveAnchor(view.state.doc, anchor)).toEqual({ from: 8, to: 10 })
  })

  it('finds the content when more than 200 nearer matches are not valid', async () => {
    const { view } = await createEditor('```\nx\na\n```')
    const anchor = createAnchor(view.state.doc, { from: 2, to: 4 })!
    const { schema } = view.state
    const paragraph = (text: string) =>
      schema.node('paragraph', null, [schema.text(text)])
    // Each pair of paragraphs gives a match in the text index that has a
    // line break of the index in it.
    const pairs = Array.from({ length: 210 }, () => [
      paragraph('x'),
      paragraph('a'),
    ]).flat()
    view.dispatch(view.state.tr.insert(0, pairs))
    const size = pairs.reduce((sum, node) => sum + node.nodeSize, 0)
    expect(resolveAnchor(view.state.doc, anchor)).toEqual({
      from: size + 2,
      to: size + 4,
    })
  })

  it('returns null when the document does not have the content', async () => {
    const { view } = await createEditor('one two three')
    const anchor = createAnchor(view.state.doc, rangeOf(view, 'two'))!
    const { from, to } = rangeOf(view, 'two')
    view.dispatch(view.state.tr.delete(from, to))
    expect(resolveAnchor(view.state.doc, anchor)).toBeNull()
  })
})
