import { parserCtx, serializerCtx } from '@milkdown/core'
import { describe, expect, it } from 'vitest'

import {
  createBlockSerializer,
  cutText,
  formatBlock,
  formatMarker,
  formatResult,
  parseRef,
} from '../format'
import { createEditor } from './helpers'

describe('the marker format', () => {
  it('formats a marker and a block', () => {
    expect(formatMarker('b7')).toBe('[b7]')
    expect(formatBlock('b7', '## Title')).toBe('[b7]\n## Title')
    expect(formatBlock('b7', '')).toBe('[b7]')
  })

  it('puts one blank line between the status and the body', () => {
    expect(formatResult(['One.', 'Two.'], '[b1]\nText')).toBe(
      'One.\nTwo.\n\n[b1]\nText'
    )
    expect(formatResult(['One.'])).toBe('One.')
  })

  it('reads a ref or a marker', () => {
    expect(parseRef('b7')).toBe('b7')
    expect(parseRef(' [b7] ')).toBe('b7')
    expect(parseRef('7')).toBeUndefined()
    expect(parseRef('b7x')).toBeUndefined()
    expect(parseRef('[[b7]]')).toBeUndefined()
  })

  it('does not cut a surrogate pair', () => {
    expect(cutText('ab😀c', 3)).toBe('ab')
    expect(cutText('ab😀c', 4)).toBe('ab😀')
    expect(cutText('abc', 5)).toBe('abc')
  })
})

describe('the serializer of one block', () => {
  const markdown = [
    '# Title',
    'line one\\\nline two',
    '- a\n- b\n\n  more text',
    '1. x\n2. y',
    '```js\n[b3]\n\ncode\n```',
    '| a | b |\n| - | - |\n| 1 | 2 |',
    '> quote\n>\n> - item',
    '***',
  ]

  it('gives each block the markdown it has in the document', async () => {
    const { editor, view } = await createEditor(markdown.join('\n\n'))
    const serialize = createBlockSerializer(editor.ctx.get(serializerCtx))
    const { doc } = view.state
    expect(doc.childCount).toBe(markdown.length)
    doc.forEach((_, __, index) => {
      expect(serialize(doc, index)).toBe(markdown[index])
    })
    // The full document is the same blocks with one blank line between
    // them, and a trailing newline.
    expect(editor.ctx.get(serializerCtx)(doc)).toBe(
      `${markdown.join('\n\n')}\n`
    )
  })

  it('gives a list after a list the marker of the full document', async () => {
    const { editor, view } = await createEditor('Text')
    const parse = editor.ctx.get(parserCtx)
    const serializer = editor.ctx.get(serializerCtx)
    const block = (markdown: string) => parse(markdown).firstChild!
    // Markdown cannot give two lists with the same marker next to each
    // other, so make the nodes one by one.
    const doc = view.state.schema.topNodeType.create(null, [
      block('- a'),
      block('- b'),
      block('- c'),
      block('Text'),
      block('- d'),
      block('1. e'),
      block('1. f'),
      block('+ g'),
    ])
    const serialize = createBlockSerializer(serializer)
    const blocks = doc.children.map((_, index) => serialize(doc, index))
    expect(blocks).toEqual([
      '- a',
      '* b',
      '- c',
      'Text',
      '- d',
      '1. e',
      '1) f',
      '+ g',
    ])
    expect(serializer(doc)).toBe(`${blocks.join('\n\n')}\n`)
  })

  it('gives each list of a long run the marker of the full document', async () => {
    const { editor, view } = await createEditor('Text')
    const parse = editor.ctx.get(parserCtx)
    const serializer = editor.ctx.get(serializerCtx)
    const block = (markdown: string) => parse(markdown).firstChild!
    const runs = [
      Array.from({ length: 40 }, (_, i) => block(`- a${i}`)),
      Array.from({ length: 40 }, (_, i) => block(`1. a${i}`)),
      [
        '- a',
        '* b',
        '* c',
        '- d',
        '+ e',
        '+ f',
        '+ g',
        '1. h',
        '1. i',
        '1) j',
        '* k',
        '* l',
      ].map(block),
    ]
    for (const run of runs) {
      const doc = view.state.schema.topNodeType.create(null, [
        block('Text'),
        ...run,
      ])
      const serialize = createBlockSerializer(serializer)
      const blocks = doc.children.map((_, index) => serialize(doc, index))
      expect(blocks.join('\n\n')).toBe(serializer(doc).slice(0, -1))
      // Each block reads back as one block.
      expect(parse(blocks.join('\n\n')).childCount).toBe(doc.childCount)
    }
  })

  it('serializes each list of a long run a fixed number of times', async () => {
    const { editor, view } = await createEditor('Text')
    const parse = editor.ctx.get(parserCtx)
    const serializer = editor.ctx.get(serializerCtx)
    let calls = 0
    const serialize = createBlockSerializer((doc) => {
      calls++
      return serializer(doc)
    })
    const list = parse('- a').firstChild!
    const doc = view.state.schema.topNodeType.create(
      null,
      Array.from({ length: 1000 }, () => list.copy(list.content))
    )
    for (let i = 0; i < doc.childCount; i++) serialize(doc, i)
    expect(calls).toBeLessThanOrEqual(2 * doc.childCount)
    calls = 0
    for (let i = 0; i < doc.childCount; i++) serialize(doc, i)
    expect(calls).toBe(0)
  })

  it('keeps the result for a run of lists', async () => {
    const { editor, view } = await createEditor('- a\n\n* b')
    let calls = 0
    const serializer = editor.ctx.get(serializerCtx)
    const serialize = createBlockSerializer((doc) => {
      calls++
      return serializer(doc)
    })
    const { doc } = view.state
    expect(serialize(doc, 1)).toBe('* b')
    const first = calls
    expect(serialize(doc, 1)).toBe('* b')
    expect(calls).toBe(first)
  })

  it('gives an empty paragraph the markdown that reads back as it', async () => {
    const { editor, view } = await createEditor('Text')
    const serialize = createBlockSerializer(editor.ctx.get(serializerCtx))
    const { schema } = view.state
    const doc = schema.topNodeType.create(
      null,
      schema.nodes.paragraph!.create()
    )
    // Alone, the serializer drops an empty paragraph at the end of a
    // document. Before another block, it writes `<br />`.
    expect(serialize(doc, 0)).toBe('<br />')
    expect(editor.ctx.get(parserCtx)('<br />').toJSON()).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph' }],
    })
    // A serializer without a form for the block gives no markdown.
    expect(createBlockSerializer(() => '\n')(doc, 0)).toBe('')
  })

  it('keeps the result for a node object', async () => {
    const { editor, view } = await createEditor('Text')
    let calls = 0
    const serializer = editor.ctx.get(serializerCtx)
    const serialize = createBlockSerializer((doc) => {
      calls++
      return serializer(doc)
    })
    const { doc } = view.state
    expect(serialize(doc, 0)).toBe('Text')
    expect(serialize(doc, 0)).toBe('Text')
    expect(calls).toBe(1)
  })
})
