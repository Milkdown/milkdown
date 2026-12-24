import type { Node, Schema } from '@milkdown/prose/model'

import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
} from '@milkdown/core'
import { history, undo } from '@milkdown/prose/history'
import { NodeSelection, TextSelection } from '@milkdown/prose/state'
import { $prose, callCommand, getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import {
  codeBlockSchema,
  commonmark,
  turnIntoTextCommand,
  wrapInHeadingCommand,
} from '..'
import { withEditor } from './test-utils'

const historyPlugin = $prose(() => history())

function viewOf(editor: Editor) {
  return editor.ctx.get(editorViewCtx)
}

function turnIntoText(editor: Editor) {
  const view = viewOf(editor)
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))
  )
  editor.action(callCommand(turnIntoTextCommand.key))
  const markdown = editor.action(getMarkdown())
  return {
    doc: view.state.doc.toString(),
    markdown,
    reopened: editor.ctx.get(parserCtx)(markdown).toString(),
  }
}

// ProseMirror turns the `\r` of `\r\n` into a break, and keeps the `\n` as
// text, when a code block becomes a paragraph.
describe('the line ends of a code block', () => {
  it.each(['a\r\nb', 'a\rb', 'a\r\r\nb'])(
    'are `\\n` after an insert of %j',
    async (code) => {
      const result = await withEditor('```\n```\n', (editor) => {
        const view = viewOf(editor)
        view.dispatch(view.state.tr.insertText(code, 1))
        expect(view.state.doc.textContent).toBe(code.replace(/\r\n?/g, '\n'))
        return turnIntoText(editor)
      })
      expect(result.reopened).toBe(result.doc)
      expect(result.doc).not.toContain('\\n')
    }
  )

  it('are single breaks in a paragraph after an insert of CRLF', async () => {
    const result = await withEditor('```\n```\n', (editor) => {
      const view = viewOf(editor)
      view.dispatch(view.state.tr.insertText('a\r\nb', 1))
      return turnIntoText(editor)
    })
    expect(result.doc).toBe('doc(paragraph("a", hardbreak, "b"))')
    expect(result.markdown).toBe('a\\\nb\n')
  })

  it('are `\\n` in a JSON document when the editor is created', async () => {
    const editor = Editor.make()
      .config((ctx) => {
        ctx.set(defaultValueCtx, {
          type: 'json',
          value: {
            type: 'doc',
            content: [
              {
                type: 'code_block',
                attrs: { language: '' },
                content: [{ type: 'text', text: 'a\r\nb' }],
              },
            ],
          },
        })
      })
      .use(commonmark)
    await editor.create()
    try {
      expect(viewOf(editor).state.doc.textContent).toBe('a\nb')
      expect(turnIntoText(editor).doc).toBe(
        'doc(paragraph("a", hardbreak, "b"))'
      )
    } finally {
      await editor.destroy()
    }
  })

  it('come back with the insert in one undo', async () => {
    const doc = await withEditor(
      '```\n```\n',
      (editor) => {
        const view = viewOf(editor)
        view.dispatch(view.state.tr.insertText('a\r\nb', 1))
        undo(view.state, view.dispatch)
        return view.state.doc.toString()
      },
      commonmark,
      historyPlugin
    )
    expect(doc).toBe('doc(code_block)')
  })

  it.each(['X\rY', 'X\r\nY'])(
    'keep the cursor after an insert of %j in the middle',
    async (text) => {
      const result = await withEditor('```\nabcd\n```\n', (editor) => {
        const view = viewOf(editor)
        // Between `b` and `c`.
        const tr = view.state.tr.setSelection(
          TextSelection.create(view.state.doc, 3)
        )
        view.dispatch(tr.insertText(text))
        return {
          text: view.state.doc.textContent,
          cursor: view.state.selection.from,
        }
      })
      expect(result).toEqual({ text: 'abX\nYcd', cursor: 6 })
    }
  )

  it('make one step for a text with many line ends', async () => {
    const lines = Array.from({ length: 4000 }, (_, i) => `line ${i}`)
    const result = await withEditor('```\n```\n', (editor) => {
      const { state } = viewOf(editor)
      const { state: next, transactions } = state.applyTransaction(
        state.tr.insertText(lines.join('\r\n'), 1)
      )
      return {
        text: next.doc.textContent,
        steps: transactions.map((tr) => tr.steps.length),
      }
    })
    expect(result.text).toBe(lines.join('\n'))
    expect(result.steps).toEqual([1, 1])
  })

  it('keep a selection across many line ends', async () => {
    const selection = await withEditor('```\nab\n```\n', (editor) => {
      const view = viewOf(editor)
      const tr = view.state.tr.insertText('1\r\n2\r\n3\r4', 2)
      // `a1\r\n2\r\n3\r4b`: from after `1` to after `4`.
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 3, 11)))
      expect(view.state.doc.textContent).toBe('a1\n2\n3\n4b')
      const { anchor, head } = view.state.selection
      return { anchor, head }
    })
    // `a1\n2\n3\n4b`: still from after `1` to after `4`.
    expect(selection).toEqual({ anchor: 3, head: 9 })
  })

  // An earlier change with history in the same text must stay mapped, so
  // that undo still finds it.
  it.each([
    ['few', 'X\r\nY'],
    ['many', Array.from({ length: 100 }, () => 'X').join('\r\n')],
  ])(
    'keep an earlier change in the text for undo, with %s line ends',
    async (_, text) => {
      const doc = await withEditor(
        '```\nabcd\n```\n',
        (editor) => {
          const view = viewOf(editor)
          // `Z` between `b` and `c`, with history.
          view.dispatch(view.state.tr.insertText('Z', 3))
          // The line ends between `c` and `d`, without history.
          view.dispatch(
            view.state.tr.insertText(text, 5).setMeta('addToHistory', false)
          )
          undo(view.state, view.dispatch)
          return view.state.doc.textContent
        },
        commonmark,
        historyPlugin
      )
      expect(doc).toBe(`abc${text.replace(/\r\n/g, '\n')}d`)
    }
  )

  it('keep an earlier change for undo between many new line ends', async () => {
    const many = Array.from({ length: 100 }, () => 'X').join('\r\n')
    const doc = await withEditor(
      '```\nabcd\n```\n',
      (editor) => {
        const view = viewOf(editor)
        // `Z` between `b` and `c`, with history.
        view.dispatch(view.state.tr.insertText('Z', 3))
        // Line ends on the two sides of `Z`, in one change without history.
        const tr = view.state.tr.insertText(many, 2)
        tr.insertText(many, tr.mapping.map(4))
        view.dispatch(tr.setMeta('addToHistory', false))
        undo(view.state, view.dispatch)
        return view.state.doc.textContent
      },
      commonmark,
      historyPlugin
    )
    const lines = many.replace(/\r\n/g, '\n')
    expect(doc).toBe(`a${lines}b${lines}cd`)
  })

  it('make one step for more than 64 changed ranges', async () => {
    const steps = await withEditor(
      `\`\`\`\n${'xx'.repeat(100)}\n\`\`\`\n`,
      (editor) => {
        const { state } = viewOf(editor)
        const { tr } = state
        // A CRLF after each `xx`, from the end: 100 ranges.
        for (let pos = 201; pos > 1; pos -= 2) tr.insertText('\r\n', pos)
        const { state: next, transactions } = state.applyTransaction(tr)
        expect(next.doc.textContent).toBe('xx\n'.repeat(100))
        return transactions[1]!.steps.length
      }
    )
    expect(steps).toBe(1)
  })

  it('count a character outside the BMP as two positions', async () => {
    const text = await withEditor('```\n```\n', (editor) => {
      const view = viewOf(editor)
      view.dispatch(view.state.tr.insertText('a\r\n\u{1F600}b\r\nc', 1))
      return view.state.doc.textContent
    })
    expect(text).toBe('a\n\u{1F600}b\nc')
  })

  it('stay in a paragraph', async () => {
    const doc = await withEditor('x\n', (editor) => {
      const view = viewOf(editor)
      view.dispatch(view.state.tr.insertText('a\rb', 1))
      return view.state.doc.textContent
    })
    expect(doc).toBe('a\rbx')
  })

  it('make one break in a heading', async () => {
    const doc = await withEditor('```\n```\n', (editor) => {
      const view = viewOf(editor)
      view.dispatch(view.state.tr.insertText('a\r\nb', 1))
      editor.action(callCommand(wrapInHeadingCommand.key, 1))
      return view.state.doc.toString()
    })
    expect(doc).toBe('doc(heading("a", hardbreak, "b"))')
  })
})

// A code block of an extended schema can hold marks.
describe('the line ends of a code block with marks', () => {
  const withMarks = codeBlockSchema.extendSchema((prev) => (ctx) => ({
    ...prev(ctx),
    marks: '_',
  }))

  const insert = (
    markdown: string,
    pos: number,
    make: (schema: Schema) => Node[]
  ) =>
    withEditor(
      markdown,
      (editor) => {
        const view = viewOf(editor)
        view.dispatch(view.state.tr.insert(pos, make(view.state.schema)))
        return view.state.doc.toString()
      },
      commonmark,
      withMarks
    )
  const strong = (schema: Schema) => [schema.marks.strong!.create()]

  it.each<[string, (schema: Schema) => Node[], string]>([
    [
      'a mark before',
      (schema) => [schema.text('a\r', strong(schema)), schema.text('\nb')],
      'doc(code_block(strong("a"), "\\nb"))',
    ],
    [
      'a mark after',
      (schema) => [schema.text('a\r'), schema.text('\nb', strong(schema))],
      'doc(code_block("a", strong("\\nb")))',
    ],
  ])(
    'make one line end of a CRLF across texts with %s',
    async (_, make, doc) => {
      expect(await insert('```\n```\n', 1, make)).toBe(doc)
    }
  )

  it('make one line end of a new `\r` before an old `\n`', async () => {
    const doc = await insert('```\na\nb\n```\n', 2, (schema) => [
      schema.text('\r', strong(schema)),
    ])
    expect(doc).toBe('doc(code_block("a\\nb"))')
  })

  // A link does not grow at its end. The `\n` must keep it anyway.
  it('keep the mark of a `\r` alone at the end of a link', async () => {
    const doc = await insert('```\nb\n```\n', 1, (schema) => [
      schema.text('a\r', [
        schema.marks.link!.create({ href: 'https://example.com' }),
      ]),
    ])
    expect(doc).toContain('link("a\\n")')
  })

  // An extended schema can let a code block hold other inline nodes.
  const withInline = codeBlockSchema.extendSchema((prev) => (ctx) => ({
    ...prev(ctx),
    content: 'inline*',
    marks: '_',
  }))

  it.each<[string, (schema: Schema) => Node[], string]>([
    [
      'line ends in the texts around it',
      (schema) => [
        schema.text('a\r\nb'),
        schema.nodes.hardbreak!.create(),
        schema.text('c\rd'),
      ],
      'doc(code_block("a\\nb", hardbreak, "c\\nd"))',
    ],
    [
      'a `\r` before it and a `\n` after it',
      (schema) => [
        schema.text('a\r'),
        schema.nodes.hardbreak!.create(),
        schema.text('\nb'),
      ],
      'doc(code_block("a\\n", hardbreak, "\\nb"))',
    ],
  ])('keep another inline node, with %s', async (_, make, expected) => {
    const doc = await withEditor(
      '```\n```\n',
      (editor) => {
        const view = viewOf(editor)
        view.dispatch(view.state.tr.insert(1, make(view.state.schema)))
        return view.state.doc.toString()
      },
      commonmark,
      withInline
    )
    expect(doc).toBe(expected)
  })

  it('keep the selection of an inline node in the span', async () => {
    const selection = await withEditor(
      '```\n```\n',
      (editor) => {
        const view = viewOf(editor)
        const { schema } = view.state
        const tr = view.state.tr.insert(1, [
          schema.text('a\r'),
          schema.nodes.image!.create({ src: 'x.png' }),
          schema.text('b\r'),
        ])
        view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, 3)))
        return view.state.selection
      },
      commonmark,
      withInline
    )
    expect(selection).toBeInstanceOf(NodeSelection)
    expect((selection as NodeSelection).node.type.name).toBe('image')
    expect(selection.from).toBe(3)
  })

  it('keep an earlier change for undo when a mark spans it', async () => {
    const doc = await withEditor(
      '```\nabcd\n```\n',
      (editor) => {
        const view = viewOf(editor)
        // `Z` between `b` and `c`, with history.
        view.dispatch(view.state.tr.insertText('Z', 3))
        // A CRLF on each side of `Z`, and a mark over all, without history.
        const tr = view.state.tr.insertText('\r\n', 2)
        tr.insertText('\r\n', tr.mapping.map(4))
        tr.addMark(
          1,
          tr.doc.child(0).nodeSize - 1,
          view.state.schema.marks.strong!.create()
        )
        view.dispatch(tr.setMeta('addToHistory', false))
        undo(view.state, view.dispatch)
        return view.state.doc.textContent
      },
      commonmark,
      withMarks,
      historyPlugin
    )
    expect(doc).toBe('a\nb\ncd')
  })
})
