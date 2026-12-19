import {
  Editor,
  editorViewCtx,
  marksCtx,
  nodesCtx,
  serializerCtx,
} from '@milkdown/core'
import { Fragment, Slice } from '@milkdown/prose/model'
import { describe, expect, it } from 'vitest'

import { clipboard } from '.'
import { isPureText } from './__internal__/is-pure-text'

describe('isPureText', () => {
  it('returns true for a single unmarked text node', () => {
    expect(isPureText({ type: 'text', text: 'hello' })).toBe(true)
    expect(
      isPureText([
        { type: 'paragraph', content: [{ type: 'text', text: 'a' }] },
      ])
    ).toBe(true)
  })

  it('returns false when the text node carries marks', () => {
    expect(
      isPureText({
        type: 'text',
        text: 'Milkdown',
        marks: [{ type: 'link', attrs: { href: 'https://milkdown.dev' } }],
      })
    ).toBe(false)
    expect(
      isPureText([
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'bold',
              marks: [{ type: 'strong' }],
            },
          ],
        },
      ])
    ).toBe(false)
  })
})

describe('clipboardTextSerializer', () => {
  it('serializes a single marked text node as Markdown without trailing newline', async () => {
    const editor = Editor.make()
      .config((ctx) => {
        ctx.set(nodesCtx, [
          [
            'doc',
            {
              content: 'paragraph+',
              parseMarkdown: {
                match: ({ type }) => type === 'root',
                runner: (state, node, type) => {
                  state.injectRoot(node, type)
                },
              },
              toMarkdown: {
                match: (node) => node.type.name === 'doc',
                runner: (state, node) => {
                  state.openNode('root')
                  state.next(node.content)
                },
              },
            },
          ],
          [
            'paragraph',
            {
              content: 'inline*',
              group: 'block',
              parseDOM: [{ tag: 'p' }],
              toDOM: () => ['p', 0],
              parseMarkdown: {
                match: ({ type }) => type === 'paragraph',
                runner: (state, node, type) => {
                  state.openNode(type).next(node.children).closeNode()
                },
              },
              toMarkdown: {
                match: (node) => node.type.name === 'paragraph',
                runner: (state, node) => {
                  state.openNode('paragraph').next(node.content).closeNode()
                },
              },
            },
          ],
          [
            'text',
            {
              group: 'inline',
              parseMarkdown: {
                match: ({ type }) => type === 'text',
                runner: (state, node) => {
                  state.addText(node.value as string)
                },
              },
              toMarkdown: {
                match: (node) => node.type.name === 'text',
                runner: (state, node) => {
                  state.addNode('text', undefined, node.text as string)
                },
              },
            },
          ],
        ])
        ctx.set(marksCtx, [
          [
            'link',
            {
              attrs: { href: { default: '' } },
              parseDOM: [{ tag: 'a[href]' }],
              toDOM: (mark) => ['a', { href: mark.attrs.href }, 0],
              parseMarkdown: {
                match: ({ type }) => type === 'link',
                runner: (state, node, markType) => {
                  state
                    .openMark(markType, { href: node.url })
                    .next(node.children)
                    .closeMark(markType)
                },
              },
              toMarkdown: {
                match: (mark) => mark.type.name === 'link',
                runner: (state, mark) => {
                  state.withMark(mark, 'link', undefined, {
                    url: mark.attrs.href,
                  })
                },
              },
            },
          ],
        ])
      })
      .use(clipboard)

    await editor.create()

    const view = editor.ctx.get(editorViewCtx)
    const { schema } = view.state
    const linkMark = schema.marks.link!.create({ href: 'https://milkdown.dev' })
    const plugin = view.state.plugins.find(
      (candidate) => candidate.props.clipboardTextSerializer
    )
    const serialize = plugin?.props.clipboardTextSerializer

    expect(serialize).toBeDefined()

    // Inline-only slice containing a single linked text node
    const inlineSlice = new Slice(
      Fragment.from(schema.text('Milkdown', [linkMark])),
      0,
      0
    )
    expect(serialize!.call(plugin!, inlineSlice, view)).toBe(
      '[Milkdown](https://milkdown.dev)'
    )

    // Unmarked single text node still returns plain text
    const plainSlice = new Slice(Fragment.from(schema.text('hello')), 0, 0)
    expect(serialize!.call(plugin!, plainSlice, view)).toBe('hello')

    // Block slice still uses the document serializer directly
    const blockDoc = schema.node('doc', null, [
      schema.node('paragraph', null, [schema.text('Milkdown', [linkMark])]),
    ])
    const blockSlice = new Slice(blockDoc.content, 0, 0)
    expect(serialize!.call(plugin!, blockSlice, view)).toBe(
      editor.ctx.get(serializerCtx)(blockDoc)
    )

    await editor.destroy()
  })
})
