import type { MilkdownPlugin } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'

import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  marksCtx,
  nodesCtx,
  serializerCtx,
} from '@milkdown/core'
import {
  commonmark,
  docSchema,
  remarkPreserveEmptyLinePlugin,
} from '@milkdown/preset-commonmark'
import { Fragment, Slice } from '@milkdown/prose/model'
import { AllSelection, Plugin, TextSelection } from '@milkdown/prose/state'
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
      Slice.empty,
      false
    )

    expect(handled).toBe(true)
    expect(calls).toEqual([true])
    // The rule gets full blocks.
    expect(opens).toEqual([0, 0])
    expect(view.state.doc.textContent).toBe('PASTED')

    await editor.destroy()
  })
})

describe('handlePaste of markdown as plain text', () => {
  // Paste `text` as plain text into `markdown`, with the caret at `caret`
  // in the text of the first paragraph. Gives each block as its type name
  // and text.
  async function paste(markdown: string, caret: number, text: string) {
    const editor = Editor.make()
      .config((ctx) => ctx.set(defaultValueCtx, markdown))
      .use(commonmark)
      .use(clipboard)
    await editor.create()

    const view = editor.ctx.get(editorViewCtx)
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, 1 + caret)
      )
    )
    const data: Record<string, string> = { 'text/plain': text }
    const event = {
      clipboardData: { getData: (type: string) => data[type] ?? '' },
    } as unknown as ClipboardEvent
    view.someProp('handlePaste', (handle) =>
      handle(view, event, Slice.empty, false)
    )

    const { doc } = view.state
    const blocks: [string, string][] = []
    doc.forEach((block) => blocks.push([block.type.name, block.textContent]))
    await editor.destroy()
    return blocks
  }

  const fence = '```js\nconst a = 1\n```'

  it('keeps a fenced code block in the middle of a paragraph', async () => {
    expect(await paste('hello world', 6, fence)).toEqual([
      ['paragraph', 'hello '],
      ['code_block', 'const a = 1'],
      ['paragraph', 'world'],
    ])
  })

  it('keeps a fenced code block at the end of a paragraph', async () => {
    const blocks = await paste('hello', 5, fence)
    expect(blocks.slice(0, 2)).toEqual([
      ['paragraph', 'hello'],
      ['code_block', 'const a = 1'],
    ])
  })

  it('keeps the language of a fenced code block', async () => {
    const editor = Editor.make()
      .config((ctx) => ctx.set(defaultValueCtx, 'hello world'))
      .use(commonmark)
      .use(clipboard)
    await editor.create()
    const view = editor.ctx.get(editorViewCtx)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 7))
    )
    const event = {
      clipboardData: {
        getData: (type: string) => (type === 'text/plain' ? fence : ''),
      },
    } as unknown as ClipboardEvent
    view.someProp('handlePaste', (handle) =>
      handle(view, event, Slice.empty, false)
    )
    expect(view.state.doc.child(1).attrs.language).toBe('js')
    await editor.destroy()
  })

  it('keeps a heading in the middle of a paragraph', async () => {
    expect(await paste('hello world', 6, '# Title')).toEqual([
      ['paragraph', 'hello '],
      ['heading', 'Title'],
      ['paragraph', 'world'],
    ])
  })

  it('joins pasted text to the paragraph at the caret', async () => {
    expect(await paste('hello world', 6, 'pasted *text*')).toEqual([
      ['paragraph', 'hello pasted textworld'],
    ])
  })

  it('joins a paragraph at the start and keeps a code block at the end', async () => {
    expect(await paste('hello world', 6, `text\n\n${fence}`)).toEqual([
      ['paragraph', 'hello text'],
      ['code_block', 'const a = 1'],
      ['paragraph', 'world'],
    ])
  })
})

describe('handlePaste with a paragraph of another name', () => {
  it('joins pasted text to the block at the caret', async () => {
    const editor = Editor.make()
      .config((ctx) => {
        ctx.set(defaultValueCtx, 'hello world')
        ctx.set(nodesCtx, [
          [
            'doc',
            {
              content: 'line+',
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
            'line',
            {
              content: 'text*',
              parseDOM: [{ tag: 'p' }],
              toDOM: () => ['p', 0],
              parseMarkdown: {
                match: ({ type }) => type === 'paragraph',
                runner: (state, node, type) => {
                  state.openNode(type).next(node.children).closeNode()
                },
              },
              toMarkdown: {
                match: (node) => node.type.name === 'line',
                runner: (state, node) => {
                  state.openNode('paragraph').next(node.content).closeNode()
                },
              },
            },
          ],
          [
            'text',
            {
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
      })
      .use(clipboard)
    await editor.create()

    const view = editor.ctx.get(editorViewCtx)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 7))
    )
    const event = {
      clipboardData: {
        getData: (type: string) => (type === 'text/plain' ? 'pasted' : ''),
      },
    } as unknown as ClipboardEvent
    view.someProp('handlePaste', (handle) =>
      handle(view, event, Slice.empty, false)
    )

    const { doc } = view.state
    expect(doc.childCount).toBe(1)
    expect(doc.textContent).toBe('hello pastedworld')
    await editor.destroy()
  })
})

// Regression tests for #2746.
describe('clipboardTextSerializer trailing empty paragraph', () => {
  async function copySelection(
    markdown: string,
    select: (doc: Node) => TextSelection | AllSelection,
    plugins: MilkdownPlugin[] = commonmark
  ) {
    const editor = Editor.make()
      .config((ctx) => ctx.set(defaultValueCtx, markdown))
      .use(plugins)
      .use(clipboard)
    await editor.create()

    const view = editor.ctx.get(editorViewCtx)
    const plugin = view.state.plugins.find(
      (candidate) => candidate.props.clipboardTextSerializer
    )
    const serialize = plugin?.props.clipboardTextSerializer
    view.dispatch(view.state.tr.setSelection(select(view.state.doc)))
    const output = serialize!.call(
      plugin!,
      view.state.selection.content(),
      view
    )
    await editor.destroy()
    return output
  }

  it('keeps an empty paragraph at the end of a selection', async () => {
    // [p('First line') 0..12, p() 12..14, p('Second line') 14..27]
    const output = await copySelection(
      'First line\n\n<br />\n\nSecond line\n',
      (doc) => TextSelection.create(doc, 1, doc.child(0).nodeSize + 1)
    )
    expect(output).toBe('First line\n\n<br />\n')
  })

  it('does not add a second placeholder at the start of the next paragraph', async () => {
    const output = await copySelection(
      'First line\n\n<br />\n\nSecond line\n',
      (doc) => TextSelection.create(doc, 1, 15)
    )
    expect(output).toBe('First line\n\n<br />\n')
  })

  it('does not add a placeholder for a truncated nonempty paragraph', async () => {
    const output = await copySelection('First line\n\nSecond line\n', (doc) =>
      TextSelection.create(doc, 1, 13)
    )
    expect(output).toBe('First line\n')
  })

  it('keeps multiple trailing empty paragraphs', async () => {
    const output = await copySelection(
      'First line\n\n<br />\n\n<br />\n\nSecond line\n',
      (doc) => TextSelection.create(doc, 1, 15)
    )
    expect(output).toBe('First line\n\n<br />\n\n<br />\n')
  })

  it('drops the typing area on select all', async () => {
    const output = await copySelection(
      'First line\n\n<br />\n',
      (doc) => new AllSelection(doc)
    )
    expect(output).toBe('First line\n')
  })

  it('writes no placeholder without remarkPreserveEmptyLinePlugin', async () => {
    const plugins = commonmark.filter(
      (plugin) => !remarkPreserveEmptyLinePlugin.includes(plugin)
    )
    const editor = Editor.make()
      .config((ctx) => ctx.set(defaultValueCtx, 'First line\n\nSecond line\n'))
      .use(plugins)
      .use(clipboard)
    await editor.create()

    const view = editor.ctx.get(editorViewCtx)
    const { paragraph } = view.state.schema.nodes
    const end = view.state.doc.firstChild!.nodeSize
    view.dispatch(view.state.tr.insert(end, paragraph!.create()))
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 13))
    )
    const plugin = view.state.plugins.find(
      (candidate) => candidate.props.clipboardTextSerializer
    )
    const output = plugin!.props.clipboardTextSerializer!.call(
      plugin!,
      view.state.selection.content(),
      view
    )
    await editor.destroy()
    expect(output).toBe('First line\n')
  })

  it('does not duplicate a placeholder with a custom doc serializer', async () => {
    const customDoc: MilkdownPlugin = (ctx) => {
      ctx.update(docSchema.key, (prev) => (innerCtx) => ({
        ...prev(innerCtx),
        toMarkdown: {
          match: (node) => node.type.name === 'doc',
          runner: (state, node) => {
            state.injectRoot('root', node.content)
          },
        },
      }))
      return async () => {}
    }
    const output = await copySelection(
      'First line\n\n<br />\n\nSecond line\n',
      (doc) => TextSelection.create(doc, 1, doc.child(0).nodeSize + 1),
      [...commonmark, customDoc]
    )
    expect(output).toBe('First line\n\n<br />\n')
  })
})
