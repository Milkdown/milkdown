import type { Editor } from '@milkdown/core'

import {
  defaultValueCtx,
  Editor as MilkdownEditor,
  editorViewCtx,
  parserCtx,
} from '@milkdown/core'
import { history, undo } from '@milkdown/prose/history'
import { DOMParser } from '@milkdown/prose/model'
import { TextSelection } from '@milkdown/prose/state'
import { $prose, callCommand, getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { commonmark, insertHardbreakCommand, wrapInHeadingCommand } from '..'
import { withEditor } from './test-utils'

const historyPlugin = $prose(() => history())

function viewOf(editor: Editor) {
  return editor.ctx.get(editorViewCtx)
}

function select(editor: Editor, pos: number) {
  const view = viewOf(editor)
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
  )
}

function stateOf(editor: Editor) {
  const markdown = editor.action(getMarkdown())
  return {
    doc: viewOf(editor).state.doc.toString(),
    markdown,
    reopened: editor.ctx.get(parserCtx)(markdown).toString(),
  }
}

const toHeading = (markdown: string, level: number) =>
  withEditor(markdown, (editor) => {
    select(editor, 1)
    editor.action(callCommand(wrapInHeadingCommand.key, level))
    return stateOf(editor)
  })

// The markdown of a heading of level 3 to 6 is one line, so the editor
// shows a space in place of a break, as the markdown does.
describe('the breaks of a heading', () => {
  it.each([3, 4, 5, 6])(
    'become spaces in a heading of level %i',
    async (level) => {
      const result = await toHeading('a\\\nb\\\nc\n', level)
      expect(result.doc).toBe('doc(heading("a b c"))')
      expect(result.markdown).toBe(`${'#'.repeat(level)} a b c\n`)
      expect(result.reopened).toBe(result.doc)
    }
  )

  it('become spaces for a soft break', async () => {
    const result = await toHeading('a\nb\n', 3)
    expect(result.doc).toBe('doc(heading("a b"))')
    expect(result.reopened).toBe(result.doc)
  })

  it.each([1, 2])('stay in a heading of level %i', async (level) => {
    const result = await toHeading('a\\\nb\n', level)
    expect(result.doc).toBe('doc(heading("a", hardbreak, "b"))')
    expect(result.reopened).toBe(result.doc)
  })

  it('become spaces when the level of a heading changes to 3', async () => {
    const result = await withEditor('a\\\nb\n===\n', (editor) => {
      select(editor, 1)
      editor.action(callCommand(wrapInHeadingCommand.key, 3))
      return stateOf(editor)
    })
    expect(result.doc).toBe('doc(heading("a b"))')
    expect(result.markdown).toBe('### a b\n')
  })

  it('become spaces when only the level attribute changes', async () => {
    const result = await withEditor('a\\\nb\n===\n', (editor) => {
      const view = viewOf(editor)
      view.dispatch(view.state.tr.setNodeAttribute(0, 'level', 3))
      return stateOf(editor)
    })
    expect(result.doc).toBe('doc(heading("a b"))')
    expect(result.markdown).toBe('### a b\n')
  })

  it('become spaces when a code block becomes the heading', async () => {
    const result = await toHeading('```\na\nb\n```\n', 3)
    expect(result.doc).toBe('doc(heading("a b"))')
    expect(result.reopened).toBe(result.doc)
  })

  it('keep a link across a soft break as one link', async () => {
    const result = await toHeading('[a\nb](https://example.com)\n', 3)
    expect(result.markdown).toBe('### [a b](https://example.com)\n')
    expect(result.reopened).toBe(result.doc)
  })

  it('become spaces in a heading from HTML', async () => {
    const doc = await withEditor('x\n', (editor) => {
      const view = viewOf(editor)
      const dom = document.createElement('div')
      dom.innerHTML = '<h3>a<br>b</h3><p>c</p>'
      const { content } = DOMParser.fromSchema(view.state.schema).parse(dom)
      view.dispatch(
        view.state.tr.replaceWith(0, view.state.doc.content.size, content)
      )
      return view.state.doc.toString()
    })
    expect(doc).toBe('doc(heading("a b"), paragraph("c"))')
  })

  it('stay in the other blocks of the change', async () => {
    const result = await withEditor('a\\\nb\n\nc\\\nd\n', (editor) => {
      select(editor, 1)
      editor.action(callCommand(wrapInHeadingCommand.key, 3))
      return stateOf(editor)
    })
    expect(result.doc).toBe(
      'doc(heading("a b"), paragraph("c", hardbreak, "d"))'
    )
  })

  it('come back with one undo', async () => {
    const result = await withEditor(
      'a\\\nb\n',
      (editor) => {
        select(editor, 1)
        editor.action(callCommand(wrapInHeadingCommand.key, 3))
        const view = viewOf(editor)
        undo(view.state, view.dispatch)
        return view.state.doc.toString()
      },
      commonmark,
      historyPlugin
    )
    expect(result).toBe('doc(paragraph("a", hardbreak, "b"))')
  })
})

// Markdown cannot give a heading of level 3 with a break, but JSON can.
async function withJson<T>(fn: (editor: Editor) => T) {
  const editor = MilkdownEditor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, {
        type: 'json',
        value: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'x' }] },
            {
              type: 'heading',
              attrs: { level: 3, id: 'a-b' },
              content: [
                { type: 'text', text: 'a' },
                { type: 'hardbreak', attrs: { isInline: true } },
                { type: 'text', text: 'b' },
              ],
            },
            { type: 'paragraph', content: [{ type: 'text', text: 'y' }] },
          ],
        },
      })
    })
    .use(commonmark)
    .use(historyPlugin)
  await editor.create()
  try {
    return fn(editor)
  } finally {
    await editor.destroy()
  }
}

// The heading `a`, break, `b` is at 3. Its content starts at 4.
describe('a heading with a break that a change does not touch', () => {
  it('keeps the break when the change is on both sides of it', async () => {
    const doc = await withJson((editor) => {
      const view = viewOf(editor)
      // The second insert is in `y`, after the first insert moved it by 1.
      view.dispatch(view.state.tr.insertText('1', 1).insertText('2', 10))
      return view.state.doc.toString()
    })
    expect(doc).toBe(
      'doc(paragraph("1x"), heading("a", hardbreak, "b"), paragraph("2y"))'
    )
  })

  it('gets a space when a mark is added to it', async () => {
    const doc = await withJson((editor) => {
      const view = viewOf(editor)
      const { schema } = view.state
      view.dispatch(
        view.state.tr.addMark(4, 7, schema.marks.emphasis!.create())
      )
      return view.state.doc.toString()
    })
    expect(doc).toBe(
      'doc(paragraph("x"), heading(emphasis("a b")), paragraph("y"))'
    )
  })

  it('gets the break back with an undo', async () => {
    const doc = await withJson((editor) => {
      const view = viewOf(editor)
      view.dispatch(view.state.tr.insertText('z', 4))
      expect(view.state.doc.child(1).textContent).toBe('za b')
      undo(view.state, view.dispatch)
      return view.state.doc.toString()
    })
    expect(doc).toBe(
      'doc(paragraph("x"), heading("a", hardbreak, "b"), paragraph("y"))'
    )
  })
})

describe('a new break in a heading', () => {
  const insertBreak = (markdown: string) =>
    withEditor(markdown, (editor) => {
      select(editor, 2)
      editor.action(callCommand(insertHardbreakCommand.key))
      return viewOf(editor).state.doc.toString()
    })

  it('is refused in a heading of level 3', async () => {
    expect(await insertBreak('### ab\n')).toBe('doc(heading("ab"))')
  })

  it('is kept in a heading of level 2', async () => {
    expect(await insertBreak('## ab\n')).toBe(
      'doc(heading("a", hardbreak, "b"))'
    )
  })
})
