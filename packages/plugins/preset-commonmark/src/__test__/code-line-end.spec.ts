import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
} from '@milkdown/core'
import { history, undo } from '@milkdown/prose/history'
import { TextSelection } from '@milkdown/prose/state'
import { $prose, callCommand, getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { commonmark, turnIntoTextCommand, wrapInHeadingCommand } from '..'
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
