import type { EditorView } from '@milkdown/prose/view'

import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { NodeSelection, TextSelection } from '@milkdown/prose/state'
import { CellSelection } from '@milkdown/prose/tables'
import { afterEach, describe, expect, it } from 'vitest'

import type { TableNodeView } from '../view/view'

import { tableBlock } from '..'

const editors: Editor[] = []

afterEach(async () => {
  for (const editor of editors.splice(0)) await editor.destroy()
})

const markdown = `
| name  | age |
| ----- | --- |
| Alice | 28  |
| Bob   | 31  |
`

async function createEditor(value = markdown) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, value)
    })
    .use(commonmark)
    .use(gfm)
    .use(tableBlock)
  await editor.create()
  editors.push(editor)
  return editor.ctx.get(editorViewCtx)
}

function findText(view: EditorView, text: string) {
  let found = -1
  view.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text === text) found = pos
  })
  expect(found).toBeGreaterThan(0)
  return found
}

function findNode(view: EditorView, name: string) {
  let found = -1
  view.state.doc.descendants((node, pos) => {
    if (found < 0 && node.type.name === name) found = pos
  })
  expect(found).toBeGreaterThanOrEqual(0)
  return found
}

// jsdom has no layout, so `posAtCoords` is pointed at `pos` by hand.
function pointAt(view: EditorView, pos: number) {
  view.posAtCoords = () => ({ pos, inside: pos, affinity: 0 })
}

// Asks the table node view whether it takes a mousedown on `target`, the way
// prosemirror-view does before handling the event itself.
function mousedownOn(view: EditorView, target: Element | null) {
  expect(target).toBeInstanceOf(Element)
  const event = new MouseEvent('mousedown', { bubbles: true })
  Object.defineProperty(event, 'target', { value: target })
  return getTableNodeView(view).stopEvent(event)
}

function getTableNodeView(view: EditorView) {
  const dom = view.dom.querySelector('.milkdown-table-block') as HTMLElement & {
    pmViewDesc?: { spec?: TableNodeView }
  }
  const nodeView = dom.pmViewDesc?.spec
  expect(nodeView).toBeDefined()
  return nodeView!
}

function setCaret(view: EditorView, pos: number) {
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
  )
}

describe('table block mousedown', () => {
  it.each([
    'col-drag-handle',
    'row-drag-handle',
    'x-line-drag-handle',
    'y-line-drag-handle',
  ])('keeps prosemirror from handling a mousedown on the %s', async (role) => {
    const view = await createEditor()

    // prosemirror-view prevents the default action of a mousedown it handles,
    // which cancels the native drag that a drag handle starts.
    expect(
      mousedownOn(view, view.dom.querySelector(`[data-role="${role}"]`))
    ).toBe(true)
  })

  // prosemirror-view marks draggable leaf nodes, and node-selected nodes with
  // content, as `draggable`. They are content, not table handles.
  it('leaves a mousedown on a draggable image in the caret cell to prosemirror', async () => {
    const view = await createEditor(`
| name  | photo       |
| ----- | ----------- |
| Alice | ![x](a.png) |
`)
    const image = findNode(view, 'image')
    setCaret(view, image)
    pointAt(view, image)

    const img = view.dom.querySelector('td img[src="a.png"]')
    expect(img).toHaveProperty('draggable', true)
    expect(mousedownOn(view, img)).toBe(false)
  })

  it('leaves a mousedown in a cell to prosemirror', async () => {
    const view = await createEditor()
    pointAt(view, findText(view, 'Alice'))

    expect(mousedownOn(view, view.dom.querySelector('td'))).toBe(false)
    expect(mousedownOn(view, view.dom.querySelector('th'))).toBe(false)
  })

  it('leaves a mousedown in a cell to prosemirror while the table is node-selected', async () => {
    const view = await createEditor()
    view.dispatch(
      view.state.tr.setSelection(
        NodeSelection.create(view.state.doc, findNode(view, 'table'))
      )
    )
    expect(view.dom.querySelector('.milkdown-table-block')).toHaveProperty(
      'draggable',
      true
    )
    pointAt(view, findText(view, 'Bob'))

    expect(mousedownOn(view, view.dom.querySelector('td'))).toBe(false)
  })
})

describe('table block focused cell', () => {
  const focusedCells = (view: EditorView) =>
    Array.from(view.dom.querySelectorAll('.focused-cell'), (cell) => [
      cell.tagName,
      cell.textContent,
    ])

  it('marks the cell that holds the caret', async () => {
    const view = await createEditor()
    const table = view.dom.querySelector('.milkdown-table-block')

    setCaret(view, findText(view, 'Alice') + 2)
    expect(focusedCells(view)).toEqual([['TD', 'Alice']])

    setCaret(view, findText(view, 'name'))
    expect(focusedCells(view)).toEqual([['TH', 'name']])

    // Moving the mark keeps the table's node view.
    expect(view.dom.querySelector('.milkdown-table-block')).toBe(table)
  })

  it('marks no cell for a selection that is not text in one cell', async () => {
    const view = await createEditor(`${markdown}\nafter\n`)
    const { doc } = view.state
    const alice = findText(view, 'Alice')

    setCaret(view, findText(view, 'after'))
    expect(focusedCells(view)).toEqual([])

    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(doc, alice, findText(view, '28') + 1)
      )
    )
    expect(focusedCells(view)).toEqual([])

    // A cell starts two positions before its text.
    view.dispatch(
      view.state.tr.setSelection(CellSelection.create(doc, alice - 2))
    )
    expect(focusedCells(view)).toEqual([])
  })
})
