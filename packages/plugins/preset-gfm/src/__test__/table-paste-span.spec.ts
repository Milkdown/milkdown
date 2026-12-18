import type { Node } from '@milkdown/prose/model'

import { Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { TextSelection } from '@milkdown/prose/state'
import { getMarkdown } from '@milkdown/utils'
import { afterEach, describe, expect, it } from 'vitest'

import { gfm } from '..'

// A GFM table has no merged cells. prosemirror-tables reads `colspan` and
// `rowspan` from the pasted HTML without a limit and fills the table up to
// its widest row, so a huge span made that many cells and froze the editor.

function tableWith(cellAttrs: string) {
  return `<table><tr><th>a</th><th>b</th></tr><tr><td ${cellAttrs}>c</td><td>d</td></tr></table>`
}

function paste(editor: Editor, html: string) {
  const view = editor.ctx.get(editorViewCtx)
  // jsdom has no `ClipboardEvent`, and `pasteHTML` makes one without an event.
  view.pasteHTML(html, new Event('paste') as ClipboardEvent)
}

function cellsOf(editor: Editor) {
  const cells: Node[] = []
  editor.ctx.get(editorViewCtx).state.doc.descendants((node) => {
    const { name } = node.type
    if (name === 'table_cell' || name === 'table_header') cells.push(node)
  })
  return cells
}

describe('pasting a table with spans', () => {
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

  it.each([
    ['a huge colspan', 'colspan="1000000"'],
    ['an infinite colspan', 'colspan="Infinity"'],
    ['a huge rowspan', 'rowspan="1000000"'],
    ['a colspan that is not a number', 'colspan="abc"'],
    ['a negative colspan', 'colspan="-3"'],
    ['a zero rowspan', 'rowspan="0"'],
    ['a fractional colspan', 'colspan="2.5"'],
    ['a small colspan', 'colspan="3"'],
  ])('keeps the table as it is with %s', async (_name, cellAttrs) => {
    const editor = await createEditor()

    paste(editor, tableWith(cellAttrs))

    const cells = cellsOf(editor)
    expect(cells.map((cell) => cell.textContent)).toEqual(['a', 'b', 'c', 'd'])
    for (const cell of cells) {
      expect(cell.attrs.colspan).toBe(1)
      expect(cell.attrs.rowspan).toBe(1)
    }
    expect(editor.action(getMarkdown())).toBe(
      '| a  | b  |\n| :- | :- |\n| c  | d  |\n'
    )
  })

  it('drops the column widths of a cell that spanned columns', async () => {
    const editor = await createEditor()

    paste(editor, tableWith('colspan="2" data-colwidth="100,200"'))

    for (const cell of cellsOf(editor)) expect(cell.attrs.colwidth).toBeNull()
  })

  it('keeps the column width of a cell without a span', async () => {
    const editor = await createEditor()

    paste(editor, tableWith('data-colwidth="100"'))

    expect(cellsOf(editor)[2]?.attrs.colwidth).toEqual([100])
  })

  it('pastes into a table when a cell has a huge rowspan', async () => {
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)
    paste(editor, tableWith(''))
    // The caret goes into the first header cell.
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 4))
    )

    paste(editor, tableWith('rowspan="100000000"'))

    const cells = cellsOf(editor)
    expect(cells.map((cell) => cell.textContent)).toEqual(['a', 'b', 'c', 'd'])
    for (const cell of cells) expect(cell.attrs.rowspan).toBe(1)
  })
})
