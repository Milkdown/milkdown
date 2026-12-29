import '@testing-library/jest-dom/vitest'
import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  rootCtx,
  schemaCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { DOMParser, DOMSerializer } from '@milkdown/prose/model'
import { AllSelection, Plugin, TextSelection } from '@milkdown/prose/state'
import { CellSelection } from '@milkdown/prose/tables'
import { $prose, callCommand, getHTML, getMarkdown } from '@milkdown/utils'
import { expect, it } from 'vitest'

import { addRowAfterCommand, gfm, moveRowCommand, setAlignCommand } from '..'

const TABLE = '| aa | bb |\n| --- | --- |\n| cc | dd |\n'

async function createEditor(markdown: string) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const editor = Editor.make()
  editor.config((ctx) => {
    ctx.set(rootCtx, root)
    ctx.set(defaultValueCtx, markdown)
  })
  editor.use(commonmark)
  editor.use(gfm)
  await editor.create()
  return editor
}

const view = (editor: Editor) => editor.ctx.get(editorViewCtx)

function posOf(editor: Editor, typeName: string, nth = 0) {
  let seen = 0
  let pos = -1
  view(editor).state.doc.descendants((node, p) => {
    if (node.type.name === typeName && seen++ === nth && pos < 0) pos = p
    return true
  })
  return pos
}

const rowsOf = (editor: Editor) =>
  Array.from(view(editor).dom.querySelectorAll('tr'))

// The alignment that each cell in column `col` shows, header row first.
function columnAlignments(editor: Editor, col: number) {
  return rowsOf(editor).map((row) => row.cells[col]?.style.textAlign || null)
}

function cellPos(editor: Editor, row: number, col: number) {
  const cell = rowsOf(editor)[row]!.cells[col]!
  return view(editor).posAtDOM(cell, 0) - 1
}

function selectCell(editor: Editor, row: number, col: number) {
  const { state } = view(editor)
  view(editor).dispatch(
    state.tr.setSelection(
      TextSelection.near(state.doc.resolve(cellPos(editor, row, col) + 1))
    )
  )
}

it('should propagate a header cell alignment to the body cells below it', async () => {
  const editor = await createEditor(TABLE)
  const headerPos = posOf(editor, 'table_header')
  const header = view(editor).state.doc.nodeAt(headerPos)!

  view(editor).dispatch(
    view(editor).state.tr.setNodeMarkup(headerPos, undefined, {
      ...header.attrs,
      alignment: 'center',
    })
  )

  expect(columnAlignments(editor, 0)).toEqual(['center', 'center'])
})

it('should propagate down the header cell own column, not the first one', async () => {
  const editor = await createEditor(
    '| aa | bb | cc |\n| --- | --- | --- |\n| dd | ee | ff |\n'
  )
  const headerPos = posOf(editor, 'table_header', 1)
  const header = view(editor).state.doc.nodeAt(headerPos)!

  view(editor).dispatch(
    view(editor).state.tr.setNodeMarkup(headerPos, undefined, {
      ...header.attrs,
      alignment: 'right',
    })
  )

  expect(columnAlignments(editor, 1)).toEqual(['right', 'right'])
  expect(columnAlignments(editor, 0)).toEqual([null, null])
  expect(columnAlignments(editor, 2)).toEqual([null, null])
})

it('should still propagate when the same transaction also inserts text', async () => {
  // "Some text changed" must not be read as "nothing structural happened".
  const editor = await createEditor(TABLE)
  const headerPos = posOf(editor, 'table_header')
  const bodyPos = posOf(editor, 'table_cell')
  const header = view(editor).state.doc.nodeAt(headerPos)!

  view(editor).dispatch(
    view(editor)
      .state.tr.insertText('zz', bodyPos + 2)
      .setNodeMarkup(headerPos, undefined, {
        ...header.attrs,
        alignment: 'right',
      })
  )

  expect(columnAlignments(editor, 0)).toEqual(['right', 'right'])
})

it('should not append a transaction when no cell needs re-aligning', async () => {
  const editor = await createEditor(`${TABLE}\npara\n`)
  const state = view(editor).state
  const tr = state.tr.insertText('x', posOf(editor, 'table_cell') + 2)

  expect(state.applyTransaction(tr).transactions).toHaveLength(1)
})

it('should not append a transaction for a structural change to a consistent table', async () => {
  // A structural change reaches the walk, which then finds nothing to realign.
  const editor = await createEditor(
    '| aa | bb |\n| :---: | ---: |\n| cc | dd |\n\npara\n'
  )
  const state = view(editor).state
  const tr = state.tr.replaceWith(
    state.doc.content.size,
    state.doc.content.size,
    state.schema.nodes.paragraph!.create()
  )

  expect(tr.docChanged).toBe(true)
  expect(state.applyTransaction(tr).transactions).toHaveLength(1)
})

it('should leave a parsed table internally consistent', async () => {
  const editor = await createEditor(
    '| aa | bb |\n| :--- | ---: |\n| cc | dd |\n'
  )

  expect(columnAlignments(editor, 0)).toEqual(['left', 'left'])
  expect(columnAlignments(editor, 1)).toEqual(['right', 'right'])
})

const ALIGNED = '| a | b |\n| :-: | -: |\n| c | d |\n| e | f |\n'

it('stores the alignment in the header cells only', async () => {
  const editor = await createEditor(ALIGNED)
  view(editor).state.doc.descendants((node) => {
    if (node.type.name === 'table_cell')
      expect(node.attrs).not.toHaveProperty('alignment')
  })
  expect(editor.action(getMarkdown())).toContain('| :-: | -: |')
})

it('loads a JSON document whose body cells have an alignment', async () => {
  const editor = await createEditor(ALIGNED)
  const { doc, schema } = view(editor).state
  const json = JSON.parse(
    JSON.stringify(doc.toJSON()).replaceAll(
      '"type":"table_cell","attrs":{',
      '"type":"table_cell","attrs":{"alignment":"left",'
    )
  )
  expect(JSON.stringify(json)).toContain('"alignment":"left"')
  expect(schema.nodeFromJSON(json).eq(doc)).toBe(true)
})

it('sets the alignment of the column from a body cell', async () => {
  const editor = await createEditor(ALIGNED)
  selectCell(editor, 2, 0)
  expect(editor.action(callCommand(setAlignCommand.key, 'right'))).toBe(true)
  expect(columnAlignments(editor, 0)).toEqual(['right', 'right', 'right'])
  expect(editor.action(callCommand(setAlignCommand.key, 'right'))).toBe(false)
})

it('sets the alignment of every selected column', async () => {
  const editor = await createEditor(ALIGNED)
  const { state } = view(editor)
  view(editor).dispatch(
    state.tr.setSelection(
      CellSelection.create(
        state.doc,
        cellPos(editor, 1, 0),
        cellPos(editor, 2, 1)
      )
    )
  )
  editor.action(callCommand(setAlignCommand.key, 'left'))
  expect(columnAlignments(editor, 0)).toEqual(['left', 'left', 'left'])
  expect(columnAlignments(editor, 1)).toEqual(['left', 'left', 'left'])
})

it('shows the alignment in a new row', async () => {
  const editor = await createEditor(ALIGNED)
  selectCell(editor, 1, 0)
  editor.action(callCommand(addRowAfterCommand.key))
  expect(columnAlignments(editor, 1)).toEqual(Array(4).fill('right'))
})

it.each([
  [1, 0],
  [0, 2],
  [2, 1],
])('keeps the alignment when row %i moves to %i', async (from, to) => {
  const editor = await createEditor(ALIGNED)
  const pos = cellPos(editor, 0, 0) + 1
  editor.action(callCommand(moveRowCommand.key, { from, to, pos }))
  expect(columnAlignments(editor, 0)).toEqual(Array(3).fill('center'))
  expect(columnAlignments(editor, 1)).toEqual(Array(3).fill('right'))
  expect(editor.action(getMarkdown())).toMatch(/\| :-+: \| -+: \|/)
})

it('keeps the decorations when a transaction replaces the table with an equal one', async () => {
  const editor = await createEditor(ALIGNED)
  const { state } = view(editor)
  const table = state.doc.firstChild!
  view(editor).dispatch(
    state.tr.replaceWith(0, table.nodeSize, table.copy(table.content))
  )
  expect(columnAlignments(editor, 0)).toEqual(Array(3).fill('center'))
})

it('writes the alignment of the body cells to the HTML', async () => {
  const editor = await createEditor(ALIGNED)
  const root = document.createElement('div')
  root.innerHTML = editor.action(getHTML())
  expect(
    Array.from(root.querySelectorAll('td')).map((cell) => cell.style.textAlign)
  ).toEqual(['center', 'right', 'center', 'right'])
  expect(root.querySelector('td')).toHaveTextContent('c')
  expect(root.querySelectorAll('td p')).toHaveLength(4)
})

it('keeps the alignment of a pasted table that has no header cells', async () => {
  const editor = await createEditor('')
  let html =
    '<table><tr><td>x</td><td style="text-align:right">1</td></tr><tr><td>y</td><td style="text-align:right">2</td></tr></table>'
  view(editor).someProp('transformPastedHTML', (transform) => {
    html = transform(html, view(editor))
  })
  const root = document.createElement('div')
  root.innerHTML = html
  const { schema, tr } = view(editor).state
  const doc = DOMParser.fromSchema(schema).parse(root)
  view(editor).dispatch(tr.replaceWith(0, tr.doc.content.size, doc.content))
  expect(rowsOf(editor)).toHaveLength(2)
  expect(columnAlignments(editor, 1)).toEqual(['right', 'right'])
})

// `createEditor` does not use the clipboard plugin.
it('copies the alignment of the body cells', async () => {
  const editor = await createEditor(ALIGNED)
  const { dom } = view(editor).serializeForClipboard(
    new AllSelection(view(editor).state.doc).content()
  )
  expect(
    Array.from(dom.querySelectorAll('td')).map((cell) => cell.style.textAlign)
  ).toEqual(['center', 'right', 'center', 'right'])
})

it('uses the clipboard serializer of a plugin before the default one', async () => {
  let custom: DOMSerializer | undefined
  const editor = Editor.make()
    .config((ctx) => ctx.set(defaultValueCtx, ALIGNED))
    .use(commonmark)
    .use(gfm)
    .use(
      $prose((ctx) => {
        custom = DOMSerializer.fromSchema(ctx.get(schemaCtx))
        return new Plugin({ props: { clipboardSerializer: custom } })
      })
    )
  await editor.create()
  expect(custom).toBeDefined()
  expect(view(editor).someProp('clipboardSerializer')).toBe(custom)
  await editor.destroy()
})
