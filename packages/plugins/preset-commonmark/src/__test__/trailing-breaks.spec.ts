import type { Node, Schema } from '@milkdown/prose/model'

import { editorViewCtx, parserCtx } from '@milkdown/core'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { withEditor } from './test-utils'

type Make = (schema: Schema) => Node[]

const br = (schema: Schema) => schema.nodes.hardbreak!.create()
const marked = (schema: Schema, text: string, ...marks: string[]) =>
  schema.text(
    text,
    marks.map((mark) => schema.marks[mark]!.create())
  )

// Put the inline content in one block, and give its markdown and the
// document that the markdown gives back.
const serialize = (block: 'paragraph' | 'heading', make: Make) =>
  withEditor('x\n', (editor) => {
    const view = editor.ctx.get(editorViewCtx)
    const { schema } = view.state
    const node = schema.nodes[block]!.create(
      block === 'heading' ? { level: 1 } : null,
      make(schema)
    )
    view.dispatch(
      view.state.tr.replaceWith(0, view.state.doc.content.size, node)
    )
    const markdown = editor.action(getMarkdown())
    return {
      markdown,
      reopened: editor.ctx.get(parserCtx)(markdown).toString(),
    }
  })

describe('the breaks at the end of a block', () => {
  it.each<[string, Make]>([
    ['a bold space', (schema) => [marked(schema, ' ', 'strong')]],
    ['an italic space', (schema) => [marked(schema, ' ', 'emphasis')]],
    [
      'spaces with other marks',
      (schema) => [
        marked(schema, ' ', 'emphasis'),
        marked(schema, '  ', 'strong'),
      ],
    ],
    [
      'breaks between the spaces',
      (schema) => [marked(schema, ' ', 'strong'), br(schema), schema.text(' ')],
    ],
  ])('go with %s after them', async (_, make) => {
    for (const block of ['paragraph', 'heading'] as const) {
      const { markdown, reopened } = await serialize(block, (schema) => [
        schema.text('a'),
        br(schema),
        ...make(schema),
      ])
      expect(markdown).toBe(block === 'paragraph' ? 'a\n' : '# a\n')
      expect(reopened).toBe(`doc(${block}("a"))`)
    }
  })

  it('stay before an inline code of spaces', async () => {
    const { reopened } = await serialize('paragraph', (schema) => [
      schema.text('a'),
      br(schema),
      marked(schema, ' ', 'inlineCode'),
    ])
    expect(reopened).toBe('doc(paragraph("a", hardbreak, inlineCode(" ")))')
  })
})
