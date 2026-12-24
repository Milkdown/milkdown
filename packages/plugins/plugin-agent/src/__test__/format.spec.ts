import { serializerCtx } from '@milkdown/core'
import { afterEach, describe, expect, it } from 'vitest'

import {
  createBlockSerializer,
  cutText,
  formatBlock,
  formatMarker,
  formatResult,
  parseRef,
} from '../format'
import { createEditor, destroyEditors } from './helpers'

afterEach(destroyEditors)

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
    doc.forEach((node, _, index) => {
      expect(serialize(node)).toBe(markdown[index])
    })
    // The full document is the same blocks with one blank line between
    // them, and a trailing newline.
    expect(editor.ctx.get(serializerCtx)(doc)).toBe(
      `${markdown.join('\n\n')}\n`
    )
  })

  it('gives no markdown for an empty paragraph', async () => {
    const { editor, view } = await createEditor('Text')
    const serialize = createBlockSerializer(editor.ctx.get(serializerCtx))
    const empty = view.state.schema.nodes.paragraph!.create()
    expect(serialize(empty)).toBe('')
  })

  it('keeps the result for a node object', async () => {
    const { editor, view } = await createEditor('Text')
    let calls = 0
    const serializer = editor.ctx.get(serializerCtx)
    const serialize = createBlockSerializer((doc) => {
      calls++
      return serializer(doc)
    })
    const node = view.state.doc.child(0)
    expect(serialize(node)).toBe('Text')
    expect(serialize(node)).toBe('Text')
    expect(calls).toBe(1)
  })
})
