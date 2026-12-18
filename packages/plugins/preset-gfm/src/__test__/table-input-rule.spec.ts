import type { Node } from '@milkdown/prose/model'

import { Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { afterEach, describe, expect, it } from 'vitest'

import { gfm } from '..'

// The table input rule makes a table of the typed size. A size typed by
// mistake, such as `|1000x1000|`, made a million cells and froze the editor.

describe('table input rule', () => {
  const editors: Editor[] = []

  async function createEditor() {
    const editor = Editor.make()
    editor.use(commonmark)
    editor.use(gfm)
    editors.push(editor)
    await editor.create()
    return editor
  }

  // An editor stays in `document.body` until it is destroyed.
  afterEach(async () => {
    await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
  })

  // Type `text`, then the space that runs the input rule. The space goes
  // in as plain text when no rule takes it, as it does in a browser.
  async function type(text: string) {
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)
    view.dispatch(view.state.tr.insertText(text))
    const { from } = view.state.selection
    const handled = view.someProp('handleTextInput', (f) =>
      f(view, from, from, ' ', () => view.state.tr.insertText(' '))
    )
    if (!handled) view.dispatch(view.state.tr.insertText(' '))
    return view.state.doc
  }

  function sizeOf(doc: Node) {
    const table = doc.firstChild!
    expect(table.type.name).toBe('table')
    return {
      rows: table.childCount,
      cols: table.firstChild!.childCount,
    }
  }

  it.each([
    ['|3x3|', 3, 3],
    ['|2X5|', 5, 2],
    ['|4x1|', 2, 4],
    ['|1x0|', 2, 1],
    ['|100x100|', 100, 100],
  ])('makes a table for %s', async (text, rows, cols) => {
    const doc = await type(text)
    expect(sizeOf(doc)).toEqual({ rows, cols })
  })

  it.each([
    '|101x2|',
    '|2x101|',
    '|1000x1000|',
    '|99999999999999999999x2|',
    '|0x3|',
  ])('keeps %s as text', async (text) => {
    const doc = await type(text)
    expect(doc.childCount).toBe(1)
    expect(doc.firstChild!.type.name).toBe('paragraph')
    expect(doc.textContent).toBe(`${text} `)
  })
})
