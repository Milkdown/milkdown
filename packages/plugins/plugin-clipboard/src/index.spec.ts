import {
  Editor,
  editorViewCtx,
  marksCtx,
  nodesCtx,
  serializerCtx,
} from '@milkdown/core'
import { Fragment, Slice } from '@milkdown/prose/model'
import { Plugin, TextSelection } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'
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

// An editor with a paragraph, text and a link, and the clipboard plugin.
function makeEditor() {
  return Editor.make()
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
}

describe('clipboardTextSerializer', () => {
  it('serializes a single marked text node as Markdown without trailing newline', async () => {
    const editor = makeEditor()

    await editor.create()

    const view = editor.ctx.get(editorViewCtx)
    const { schema } = view.state
    const linkMark = schema.marks.link!.create({ href: 'https://milkdown.dev' })
    const plugin = view.state.plugins.find(
      (candidate) => candidate.props.clipboardTextSerializer
    )
    const serialize = plugin?.props.clipboardTextSerializer

    expect(serialize).toBeDefined()

    const linkParagraph = schema.node('paragraph', null, [
      schema.text('See '),
      schema.text('Milkdown', [linkMark]),
      schema.text(' docs'),
    ])
    view.dispatch(
      view.state.tr.replaceWith(0, view.state.doc.content.size, linkParagraph)
    )
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 5, 13))
    )
    expect(serialize!.call(plugin!, view.state.selection.content(), view)).toBe(
      '[Milkdown](https://milkdown.dev)'
    )

    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 4))
    )
    expect(serialize!.call(plugin!, view.state.selection.content(), view)).toBe(
      'See'
    )

    const inlineSlice = new Slice(
      Fragment.from(schema.text('Milkdown', [linkMark])),
      0,
      0
    )
    expect(serialize!.call(plugin!, inlineSlice, view)).toBe(
      '[Milkdown](https://milkdown.dev)'
    )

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

describe('handlePaste', () => {
  it('gives markdown that is pasted as plain text to the paste rules', async () => {
    const calls: boolean[] = []
    const opens: number[] = []
    const rule = $prose(
      () =>
        new Plugin({
          props: {
            transformPasted: (slice, _view, plain) => {
              calls.push(plain)
              opens.push(slice.openStart, slice.openEnd)
              const { schema } = slice.content.firstChild!.type
              const text = slice.content.textBetween(0, slice.content.size)
              return new Slice(
                Fragment.from(schema.text(text.toUpperCase())),
                0,
                0
              )
            },
          },
        })
    )
    const editor = makeEditor().use(rule)

    await editor.create()

    const view = editor.ctx.get(editorViewCtx)
    const plugin = view.state.plugins.find(
      (candidate) => candidate.props.handlePaste
    )
    const data: Record<string, string> = { 'text/plain': 'pasted' }
    const event = {
      clipboardData: { getData: (type: string) => data[type] ?? '' },
    } as unknown as ClipboardEvent

    const handled = plugin!.props.handlePaste!.call(
      plugin!,
      view,
      event,
      Slice.empty
    )

    expect(handled).toBe(true)
    expect(calls).toEqual([true])
    // The rule gets full blocks.
    expect(opens).toEqual([0, 0])
    expect(view.state.doc.textContent).toBe('PASTED')

    await editor.destroy()
  })
})
