import type { EditorView } from '@milkdown/prose/view'

import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorViewCtx,
  rootCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import {
  addRowBeforeCommand,
  gfm,
  selectCol,
  selectColCommand,
  selectRowCommand,
} from '@milkdown/preset-gfm'
import { NodeSelection, TextSelection } from '@milkdown/prose/state'
import { CellSelection } from '@milkdown/prose/tables'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import type { CellIndex, Refs } from '../view/types'
import type { TableNodeView } from '../view/view'

import {
  tableBlock,
  tableBlockConfig,
  tableBlockKeymap,
  type TableBlockConfig,
} from '..'
import { useOperation } from '../view/operation'

// A manual frame clock. `runFrame` runs the queued callbacks.
const frames = new Map<number, FrameRequestCallback>()
let nextFrameId = 0

function runFrame() {
  const due = Array.from(frames.keys())
  for (const id of due) {
    const callback = frames.get(id)
    frames.delete(id)
    callback?.(performance.now())
  }
}

const editors: Editor[] = []

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextFrameId, callback)
    return nextFrameId
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
})

afterEach(async () => {
  vi.useRealTimers()
  for (const editor of editors.splice(0)) await editor.destroy()
  frames.clear()
  vi.unstubAllGlobals()
})

const markdown = `
| name  | age |
| ----- | --- |
| Alice | 28  |
| Bob   | 31  |
`

async function createEditor(
  value = markdown,
  config: Partial<TableBlockConfig> = {}
) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, value)
      ctx.update(tableBlockConfig.key, (prev) => ({ ...prev, ...config }))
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

// Sends a mousedown to the table node view, aimed at the cell holding `text`.
function clickCell(view: EditorView, text: string) {
  pointAt(view, findText(view, text))
  expect(mousedownOn(view, view.dom.querySelector('td'))).toBe(true)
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

// The cell's paragraph starts one position before its text.
function expectCellSelected(view: EditorView, text: string) {
  const { selection } = view.state
  expect(selection).toBeInstanceOf(NodeSelection)
  expect(selection.from).toBe(findText(view, text) - 1)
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

  it('leaves a second click in a selected cell to prosemirror', async () => {
    const view = await createEditor()
    clickCell(view, 'Alice')
    runFrame()
    expectCellSelected(view, 'Alice')

    const paragraph = view.nodeDOM(findText(view, 'Alice') - 1) as Element
    expect(paragraph).toHaveProperty('draggable', true)
    expect(mousedownOn(view, paragraph)).toBe(false)
  })

  it('selects the clicked cell while the table is node-selected', async () => {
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

    clickCell(view, 'Bob')
    runFrame()

    expectCellSelected(view, 'Bob')
  })
})

describe('table block cell click', () => {
  it('selects the clicked cell when nothing changed meanwhile', async () => {
    const view = await createEditor()
    clickCell(view, 'Alice')

    runFrame()

    expectCellSelected(view, 'Alice')
  })

  it('selects the clicked cell after the browser puts the caret in it', async () => {
    const view = await createEditor()
    clickCell(view, 'Alice')

    // The browser's own handling of the click puts the caret in that cell.
    setCaret(view, findText(view, 'Alice') + 2)
    runFrame()

    expectCellSelected(view, 'Alice')
  })

  it('selects the clicked cell when leaving a cell selection', async () => {
    const view = await createEditor()
    const alice = findText(view, 'Alice')
    const age = findText(view, '28')
    // A cell starts two positions before its text.
    view.dispatch(
      view.state.tr.setSelection(
        CellSelection.create(view.state.doc, alice - 2, age - 2)
      )
    )

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    clickCell(view, 'Bob')
    setCaret(view, findText(view, 'Bob') + 1)
    vi.advanceTimersByTime(20)

    expectCellSelected(view, 'Bob')
  })

  it('does not overwrite a newer selection with the deferred click selection', async () => {
    const view = await createEditor()
    clickCell(view, 'Alice')

    // A newer selection in another cell arrives before the frame runs.
    setCaret(view, findText(view, '28') + 1)
    const newer = view.state.selection

    runFrame()

    expect(view.state.selection.eq(newer)).toBe(true)
  })

  it('keeps the caret that a key moves inside the clicked cell', async () => {
    const view = await createEditor()
    clickCell(view, 'Alice')

    // The frame is late: the key arrives and moves the caret before it.
    view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }))
    setCaret(view, findText(view, 'Alice') + 'Alice'.length)
    const caret = view.state.selection

    runFrame()

    expect(view.state.selection.eq(caret)).toBe(true)

    // The key must not have an effect on the next click.
    clickCell(view, 'Bob')
    runFrame()
    expectCellSelected(view, 'Bob')
  })

  it.each(['Control', 'Shift', 'AltGraph', 'CapsLock'])(
    'selects the clicked cell while the modifier key %s is held',
    async (key) => {
      const view = await createEditor()
      clickCell(view, 'Alice')

      view.dom.dispatchEvent(new KeyboardEvent('keydown', { key }))
      runFrame()

      expectCellSelected(view, 'Alice')
    }
  )

  it('skips the deferred click selection when the document changed', async () => {
    const view = await createEditor()
    const before = view.state.selection
    clickCell(view, 'Alice')

    // An edit after the table changes the document but not the selection.
    view.dispatch(
      view.state.tr.insertText('x', view.state.doc.content.size - 2)
    )
    expect(view.state.selection.eq(before)).toBe(true)

    expect(() => runFrame()).not.toThrow()
    expect(view.state.selection.eq(before)).toBe(true)
  })
})

describe('table block without cell selection on click', () => {
  it('leaves a mousedown in a cell to prosemirror', async () => {
    const view = await createEditor(markdown, { selectCellOnClick: false })
    const before = view.state.selection
    pointAt(view, findText(view, 'Alice'))

    expect(mousedownOn(view, view.dom.querySelector('td'))).toBe(false)
    expect(mousedownOn(view, view.dom.querySelector('th'))).toBe(false)

    runFrame()
    expect(view.state.selection.eq(before)).toBe(true)
  })

  it('still keeps prosemirror from handling a mousedown on a drag handle', async () => {
    const view = await createEditor(markdown, { selectCellOnClick: false })

    expect(
      mousedownOn(view, view.dom.querySelector('[data-role="col-drag-handle"]'))
    ).toBe(true)
  })

  it('selects the clicked cell when the option is left out of the config', async () => {
    const view = await createEditor(markdown, { selectCellOnClick: undefined })
    clickCell(view, 'Alice')
    runFrame()

    expectCellSelected(view, 'Alice')
  })
})

describe('table block buttons and accessibility', () => {
  const buttonsOf = (view: EditorView) =>
    Array.from(
      view.dom.querySelectorAll<HTMLButtonElement>(
        '.milkdown-table-block button'
      )
    )

  it('gives every button an English name by default', async () => {
    const view = await createEditor()
    const labels = buttonsOf(view).map((b) => b.getAttribute('aria-label'))
    expect(labels).toEqual([
      'Align column left',
      'Align column center',
      'Align column right',
      'Delete column',
      'Delete row',
      'Add row',
      'Add column',
    ])
    for (const button of buttonsOf(view))
      expect(button.getAttribute('title')).toBe(
        button.getAttribute('aria-label')
      )
  })

  it('takes the names from renderLabel', async () => {
    const view = await createEditor(markdown, {
      renderLabel: (type) => `label:${type}`,
    })
    expect(buttonsOf(view)[0]!.getAttribute('aria-label')).toBe(
      'label:align_col_left'
    )
  })

  // prosemirror-view would handle Enter and cancel it, and the button
  // would never get the click that activates it.
  it('keeps the keys on its buttons from prosemirror', async () => {
    const view = await createEditor()
    const keydownOn = (target: Element) => {
      const event = new KeyboardEvent('keydown', { key: 'Enter' })
      Object.defineProperty(event, 'target', { value: target })
      return getTableNodeView(view).stopEvent(event)
    }
    for (const button of buttonsOf(view)) expect(keydownOn(button)).toBe(true)
    expect(keydownOn(view.dom.querySelector('td')!)).toBe(false)
  })

  it('runs a column button from the keyboard', async () => {
    const view = await createEditor()
    clickCell(view, 'Alice')
    const alignRight = buttonsOf(view)[2]!

    // Enter or Space on a focused button fires a click with detail 0.
    alignRight.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    const rows = Array.from(view.dom.querySelectorAll('tr')).filter(
      (row) => row.querySelector('p') && row.closest('.content-dom')
    )
    expect(rows).toHaveLength(view.state.doc.child(0).childCount)
    for (const row of rows) {
      expect(row.cells[0]!.style.textAlign).toBe('right')
      expect(row.cells[1]!.style.textAlign).not.toBe('right')
    }
  })

  it('does nothing when the selection is in another table', async () => {
    const view = await createEditor(`${markdown}\nbetween\n${markdown}`)
    const tables = view.dom.querySelectorAll('.milkdown-table-block')
    expect(tables).toHaveLength(2)
    // Select the first column of the second table.
    let second = -1
    view.state.doc.forEach((node, offset) => {
      if (node.type.name === 'table') second = offset
    })
    // The table, then its header row, then the first cell.
    const $cell = view.state.doc.resolve(second + 2)
    view.dispatch(view.state.tr.setSelection(CellSelection.colSelection($cell)))

    // A button of the first table still has the focus.
    const alignRight = tables[0]!.querySelectorAll('button')[2]!
    alignRight.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    view.state.doc.forEach((table) => {
      if (table.type.name !== 'table') return
      expect(table.child(0).child(0).attrs.alignment).not.toBe('right')
    })
  })
})

describe('table block add buttons', () => {
  const twoTables = `${markdown}\nbetween\n${markdown}`

  function tablePositions(view: EditorView) {
    const positions: number[] = []
    view.state.doc.forEach((node, offset) => {
      if (node.type.name === 'table') positions.push(offset)
    })
    return positions
  }

  function rowCounts(view: EditorView) {
    const counts: number[] = []
    view.state.doc.forEach((node) => {
      if (node.type.name === 'table') counts.push(node.childCount)
    })
    return counts
  }

  // The operations of the first table, as if the pointer were on the line
  // at `lineIndex`.
  function operationsOf(view: EditorView, lineIndex: CellIndex) {
    const editor = editors[editors.length - 1]!
    const refs = {
      xLineHandleRef: ref(document.createElement('div')),
      lineHoverIndex: ref(lineIndex),
      contentWrapperRef: ref(
        view.dom.querySelector<HTMLElement>('.milkdown-table-block')
      ),
    } as unknown as Refs
    const pos = tablePositions(view)[0]!
    return useOperation(refs, editor.ctx, () => pos)
  }

  // Runs `after` once after the next transaction, like a host listener.
  function afterNextDispatch(view: EditorView, after: () => void) {
    let done = false
    view.setProps({
      dispatchTransaction(tr) {
        view.updateState(view.state.apply(tr))
        if (done) return
        done = true
        after()
      },
    })
  }

  it('adds a row and selects it', async () => {
    const view = await createEditor(twoTables)
    operationsOf(view, [1, -1]).onAddRow()
    expect(rowCounts(view)).toEqual([4, 3])

    // The new row is selected, in the first table.
    const { selection } = view.state
    expect(selection).toBeInstanceOf(CellSelection)
    expect((selection as CellSelection).isRowSelection()).toBe(true)
    expect(selection.from).toBeLessThan(tablePositions(view)[1]!)
    expect(view.state.doc.child(0).child(1).textContent).toBe('')
  })

  it('stops when a listener moves the prepared selection', async () => {
    const view = await createEditor(twoTables)
    // Another row of the same table.
    afterNextDispatch(view, () => {
      const first = tablePositions(view)[0]!
      const $cell = view.state.doc.resolve(first + 2)
      view.dispatch(
        view.state.tr.setSelection(CellSelection.rowSelection($cell))
      )
    })
    operationsOf(view, [2, -1]).onAddRow()
    expect(rowCounts(view)).toEqual([3, 3])
  })

  it('stops when a listener makes the editor readonly', async () => {
    const view = await createEditor(twoTables)
    afterNextDispatch(view, () => view.setProps({ editable: () => false }))
    operationsOf(view, [1, -1]).onAddRow()
    expect(rowCounts(view)).toEqual([3, 3])
  })

  it('dispatches the transaction of the add command as it is', async () => {
    const view = await createEditor(twoTables)
    const commands = editors[editors.length - 1]!.ctx.get(commandsCtx)
    const original = commands.get(addRowBeforeCommand.key)
    commands.create(
      addRowBeforeCommand.key,
      () => (state, dispatch, v) =>
        original()(state, (tr) => dispatch?.(tr.setMeta('origin', 'host')), v)
    )
    const metas: unknown[] = []
    view.setProps({
      dispatchTransaction(tr) {
        if (tr.docChanged) metas.push(tr.getMeta('origin'))
        view.updateState(view.state.apply(tr))
      },
    })
    operationsOf(view, [1, -1]).onAddRow()
    expect(rowCounts(view)).toEqual([4, 3])
    expect(metas).toEqual(['host'])
  })

  it('keeps the decision of a replaced select command', async () => {
    const view = await createEditor(twoTables)
    const commands = editors[editors.length - 1]!.ctx.get(commandsCtx)
    // A host that keeps the selection out of this table.
    commands.create(selectRowCommand.key, () => () => false)
    operationsOf(view, [1, -1]).onAddRow()
    expect(rowCounts(view)).toEqual([3, 3])
  })

  it('keeps the decision of a replaced add command', async () => {
    const view = await createEditor(twoTables)
    const commands = editors[editors.length - 1]!.ctx.get(commandsCtx)
    commands.create(addRowBeforeCommand.key, () => () => false)
    operationsOf(view, [1, -1]).onAddRow()
    expect(rowCounts(view)).toEqual([3, 3])
  })

  it('adds a column after the last one', async () => {
    const view = await createEditor(twoTables)
    operationsOf(view, [-1, 2]).onAddCol()
    const [first, second] = tablePositions(view).map(
      (pos) => view.state.doc.nodeAt(pos)!.child(0).childCount
    )
    expect([first, second]).toEqual([3, 2])
    expect((view.state.selection as CellSelection).isColSelection()).toBe(true)
  })

  it('adds to its own table when the selection is in another', async () => {
    const view = await createEditor(twoTables)
    const second = tablePositions(view)[1]!
    view.dispatch(
      view.state.tr.setSelection(
        CellSelection.rowSelection(view.state.doc.resolve(second + 2))
      )
    )
    operationsOf(view, [1, -1]).onAddRow()
    expect(rowCounts(view)).toEqual([4, 3])
  })

  it('does nothing when the editor is readonly', async () => {
    const view = await createEditor(twoTables)
    view.setProps({ editable: () => false })
    operationsOf(view, [1, -1]).onAddRow()
    expect(rowCounts(view)).toEqual([3, 3])
  })

  it('stops when the index is out of date', async () => {
    const view = await createEditor(twoTables)
    clickCell(view, 'Alice')
    operationsOf(view, [9, -1]).onAddRow()
    expect(rowCounts(view)).toEqual([3, 3])
  })

  it('leaves the focus where the host moved it', async () => {
    const view = await createEditor()
    clickCell(view, 'Alice')
    const focus = vi.spyOn(view, 'focus')
    const alignRight = view.dom.querySelectorAll<HTMLButtonElement>(
      '.milkdown-table-block button'
    )[2]!
    alignRight.focus()
    alignRight.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )

    const field = document.createElement('input')
    document.body.append(field)
    field.focus()
    runFrame()
    expect(focus).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(field)
    field.remove()
  })

  it('focuses the editor after a button when the focus stays', async () => {
    const view = await createEditor()
    clickCell(view, 'Alice')
    const focus = vi.spyOn(view, 'focus')
    const alignRight = view.dom.querySelectorAll<HTMLButtonElement>(
      '.milkdown-table-block button'
    )[2]!
    alignRight.focus()
    alignRight.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    runFrame()
    expect(focus).toHaveBeenCalledTimes(1)
  })

  it('drops the focus of a button when the editor is gone', async () => {
    const view = await createEditor()
    clickCell(view, 'Alice')
    const focus = vi.spyOn(view, 'focus')
    const alignRight = view.dom.querySelectorAll(
      '.milkdown-table-block button'
    )[2]!
    alignRight.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )
    await editors.pop()!.destroy()
    expect(() => runFrame()).not.toThrow()
    expect(focus).not.toHaveBeenCalled()
  })
})

describe('table block keyboard tools', () => {
  // The positions of the handles come from promises.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

  function press(view: EditorView, key: string, init: KeyboardEventInit = {}) {
    const event = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    })
    view.dom.dispatchEvent(event)
    return event
  }

  function pressOn(target: Element, key: string, init: KeyboardEventInit = {}) {
    const event = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    })
    target.dispatchEvent(event)
    return event
  }

  const activate = (button: Element | null) =>
    button!.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    )

  const label = () => document.activeElement?.getAttribute('aria-label')

  const shownGroups = (view: EditorView) =>
    view.dom.querySelectorAll('.button-group[data-show="true"]')

  async function createFocused(value = markdown) {
    const view = await createEditor(value)
    document.body.appendChild(view.dom.parentElement ?? view.dom)
    view.focus()
    return view
  }

  it('opens the column buttons for the column of the caret', async () => {
    const view = await createFocused()
    setCaret(view, findText(view, '28'))

    expect(press(view, 'F10', { altKey: true }).defaultPrevented).toBe(true)
    await settle()

    const { selection } = view.state
    expect(selection).toBeInstanceOf(CellSelection)
    expect((selection as CellSelection).isColSelection()).toBe(true)
    expect((selection as CellSelection).$headCell.index()).toBe(1)
    expect(label()).toBe('Align column left')
  })

  it('moves between the shown buttons with Tab', async () => {
    const view = await createFocused()
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true })
    await settle()

    const seen = [label()]
    for (let i = 0; i < 5; i++) {
      const event = pressOn(document.activeElement!, 'Tab')
      expect(event.defaultPrevented).toBe(true)
      seen.push(label())
    }
    expect(seen).toEqual([
      'Align column left',
      'Align column center',
      'Align column right',
      'Delete column',
      'Add column',
      'Align column left',
    ])
    pressOn(document.activeElement!, 'Tab', { shiftKey: true })
    expect(label()).toBe('Add column')
  })

  it('adds a column after the column of the caret', async () => {
    const view = await createFocused()
    setCaret(view, findText(view, 'Alice'))
    press(view, 'F10', { altKey: true })
    await settle()
    pressOn(document.activeElement!, 'Tab', { shiftKey: true })
    expect(label()).toBe('Add column')

    activate(document.activeElement)
    const table = view.state.doc.child(0)
    expect(table.child(0).childCount).toBe(3)
    expect(table.child(0).child(0).textContent).toBe('name')
    expect(table.child(0).child(1).textContent).toBe('')
    expect(table.child(0).child(2).textContent).toBe('age')

    runFrame()
    expect(view.hasFocus()).toBe(true)
  })

  it('leaves the focus where a command of the add button moved it', async () => {
    const view = await createFocused()
    const field = document.createElement('input')
    document.body.append(field)
    setCaret(view, findText(view, 'Alice'))
    press(view, 'F10', { altKey: true })
    await settle()
    pressOn(document.activeElement!, 'Tab', { shiftKey: true })
    expect(label()).toBe('Add column')

    view.setProps({
      dispatchTransaction(tr) {
        view.updateState(view.state.apply(tr))
        field.focus()
      },
    })
    activate(document.activeElement)
    expect(view.state.doc.child(0).child(0).childCount).toBe(3)
    runFrame()
    expect(document.activeElement).toBe(field)
    field.remove()
  })

  it('opens the row buttons for the row of the caret', async () => {
    const view = await createFocused()
    setCaret(view, findText(view, 'Bob'))

    press(view, 'F10', { altKey: true, shiftKey: true })
    await settle()

    const { selection } = view.state
    expect((selection as CellSelection).isRowSelection()).toBe(true)
    expect(label()).toBe('Delete row')
    pressOn(document.activeElement!, 'Tab')
    expect(label()).toBe('Add row')

    activate(document.activeElement)
    const table = view.state.doc.child(0)
    expect(table.childCount).toBe(4)
    expect(table.child(2).textContent).toBe('Bob31')
    expect(table.child(3).textContent).toBe('')
  })

  it('offers only the add button for the header row', async () => {
    const view = await createFocused()
    setCaret(view, findText(view, 'name'))

    press(view, 'F10', { altKey: true, shiftKey: true })
    await settle()
    expect(label()).toBe('Add row')

    activate(document.activeElement)
    const table = view.state.doc.child(0)
    expect(table.childCount).toBe(4)
    expect(table.child(0).textContent).toBe('nameage')
    expect(table.child(1).textContent).toBe('')
  })

  it('moves the focus back to the editor on Escape', async () => {
    const view = await createFocused()
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true })
    await settle()
    const addColumn = view.dom.querySelector<HTMLElement>(
      '[data-role="y-line-drag-handle"]'
    )!
    expect(addColumn.dataset.show).toBe('true')

    const event = pressOn(document.activeElement!, 'Escape')
    expect(event.defaultPrevented).toBe(true)
    expect(view.hasFocus()).toBe(true)
    expect(addColumn.dataset.show).toBe('false')
    expect(shownGroups(view)).toHaveLength(0)
  })

  it('leaves the keys alone out of a table and in a readonly editor', async () => {
    const view = await createFocused(`before\n${markdown}`)
    setCaret(view, findText(view, 'before'))
    expect(press(view, 'F10', { altKey: true }).defaultPrevented).toBe(false)

    setCaret(view, findText(view, '28'))
    view.setProps({ editable: () => false })
    expect(press(view, 'F10', { altKey: true }).defaultPrevented).toBe(false)
    expect(view.state.selection).toBeInstanceOf(TextSelection)
  })

  // The buttons of one line must not act on a line that the host selected.
  it('does not open the buttons when the host selects another line', async () => {
    const view = await createFocused()
    const editor = editors[editors.length - 1]!
    const commands = editor.ctx.get(commandsCtx)
    commands.create(selectColCommand.key, (payload) => (state, run) => {
      if (!payload) return false
      run?.(selectCol(0, payload.pos)(state.tr))
      return true
    })
    setCaret(view, findText(view, '28'))

    press(view, 'F10', { altKey: true })
    await settle()

    // The decision of the host stays.
    const { selection } = view.state
    expect((selection as CellSelection).$headCell.index()).toBe(0)
    expect(view.dom.contains(document.activeElement)).toBe(true)
    expect(document.activeElement?.closest('.handle')).toBeNull()
  })

  it('keeps the buttons from the pointer while one has the focus', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const view = await createFocused()
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(label()).toBe('Align column left')

    const root = view.dom.querySelector(
      '.milkdown-table-block'
    )!.firstElementChild!
    const group = view.dom.querySelector<HTMLElement>(
      '[data-role="col-drag-handle"] .button-group'
    )!
    const colHandle = group.parentElement!
    pointAt(view, findText(view, 'Alice'))
    root.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    root.dispatchEvent(new MouseEvent('pointerleave'))
    await vi.advanceTimersByTimeAsync(500)
    expect(group.dataset.show).toBe('true')
    expect(colHandle.dataset.show).toBe('true')

    pressOn(document.activeElement!, 'Escape')
    root.dispatchEvent(new MouseEvent('pointerleave'))
    await vi.advanceTimersByTimeAsync(500)
    expect(colHandle.dataset.show).toBe('false')
  })

  it('does not take the focus when the selection changed meanwhile', async () => {
    const view = await createFocused()
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true })
    setCaret(view, findText(view, 'Alice'))
    await settle()

    expect(document.activeElement?.closest('.handle')).toBeNull()
  })

  it('does not take the focus back from another control', async () => {
    const view = await createFocused()
    const input = document.createElement('input')
    document.body.appendChild(input)
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true })
    input.focus()
    await settle()

    expect(document.activeElement).toBe(input)
    expect(shownGroups(view)).toHaveLength(0)
    input.remove()
  })

  it('closes the buttons when the table changes', async () => {
    const view = await createFocused()
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true })
    await settle()
    expect(label()).toBe('Align column left')

    // A change from the host, with the same table view.
    view.dispatch(view.state.tr.insertText('x', findText(view, 'Bob')))
    expect(view.hasFocus()).toBe(true)
    expect(
      view.dom.querySelector<HTMLElement>('[data-role="y-line-drag-handle"]')
        ?.dataset.show
    ).toBe('false')
    expect(shownGroups(view)).toHaveLength(0)
  })

  it('keeps the buttons of a later open in the same task', async () => {
    const view = await createFocused()
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true })
    press(view, 'F10', { altKey: true, shiftKey: true })
    await settle()

    expect((view.state.selection as CellSelection).isRowSelection()).toBe(true)
    expect(document.activeElement?.closest('.handle')).not.toBeNull()
  })

  // A selection that leaves the line makes the table view again.
  it('focuses the editor when the selection removes a focused button', async () => {
    const view = await createFocused()
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true })
    await settle()
    const button = document.activeElement!
    expect(button.getAttribute('aria-label')).toBe('Align column left')

    setCaret(view, findText(view, 'Alice'))
    expect(button.isConnected).toBe(false)
    expect(view.hasFocus()).toBe(false)
    runFrame()
    expect(view.hasFocus()).toBe(true)
  })

  it('does not take the focus from the host when the table changes', async () => {
    const view = await createFocused()
    const field = document.createElement('input')
    document.body.append(field)
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true })
    field.focus()
    view.dispatch(view.state.tr.insertText('x', findText(view, 'Bob')))
    await settle()

    expect(document.activeElement).toBe(field)
    expect(
      view.dom.querySelector<HTMLElement>('[data-role="y-line-drag-handle"]')
        ?.dataset.show
    ).toBe('false')
    field.remove()
  })

  it('shows only the add button of the later open', async () => {
    const view = await createFocused()
    setCaret(view, findText(view, 'name'))
    press(view, 'F10', { altKey: true })
    press(view, 'F10', { altKey: true, shiftKey: true })
    await settle()

    expect(label()).toBe('Add row')
    pressOn(document.activeElement!, 'Tab')
    expect(label()).toBe('Add row')
  })

  it('leaves Tab to the browser in buttons that the pointer opened', async () => {
    const view = await createFocused()
    clickCell(view, 'Alice')
    const alignLeft = view.dom.querySelector<HTMLButtonElement>(
      '.milkdown-table-block button'
    )!
    alignLeft.focus()
    expect(pressOn(alignLeft, 'Tab').defaultPrevented).toBe(false)
  })

  it('runs a button only on the selection that opened it', async () => {
    const view = await createFocused()
    const editor = editors[editors.length - 1]!
    const column = (index: number) =>
      CellSelection.colSelection(view.state.doc.resolve(2 + index * 6))
    const opened = column(0)
    const refs = { keyboardSelection: ref(opened) } as unknown as Refs
    const { deleteSelected } = useOperation(refs, editor.ctx, () => 0)
    const cells = () => view.state.doc.child(0).child(0).childCount

    // The host selects the other column while the button has the focus.
    const other = CellSelection.colSelection(
      view.state.doc.resolve(findText(view, 'age') - 2)
    )
    expect(other.eq(opened)).toBe(false)
    view.dispatch(view.state.tr.setSelection(other))
    deleteSelected(new Event('click', { cancelable: true }))
    expect(cells()).toBe(2)

    view.dispatch(view.state.tr.setSelection(opened))
    deleteSelected(new Event('click', { cancelable: true }))
    expect(cells()).toBe(1)
  })

  it('focuses the editor when a refused add removed the button', async () => {
    const view = await createFocused()
    const commands = editors[editors.length - 1]!.ctx.get(commandsCtx)
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true })
    await settle()
    pressOn(document.activeElement!, 'Tab', { shiftKey: true })
    const addColumn = document.activeElement!
    expect(label()).toBe('Add column')

    // A host that selects another column, which makes the view again.
    commands.create(selectColCommand.key, (payload) => (state, run) => {
      if (!payload) return false
      run?.(selectCol(0, payload.pos)(state.tr))
      return true
    })
    activate(addColumn)
    expect(view.state.doc.child(0).child(0).childCount).toBe(2)
    expect(addColumn.isConnected).toBe(false)
    runFrame()
    expect(view.hasFocus()).toBe(true)
  })

  it('keeps the add button of the pointer when the focus leaves it', async () => {
    const view = await createFocused()
    const handle = view.dom.querySelector<HTMLElement>(
      '[data-role="y-line-drag-handle"]'
    )!
    handle.dataset.show = 'true'
    const button = handle.querySelector('button')!
    button.focus()
    view.focus()
    expect(handle.dataset.show).toBe('true')
  })

  it('hides the column handle of the pointer when the row buttons open', async () => {
    const view = await createFocused()
    const colHandle = view.dom.querySelector<HTMLElement>(
      '[data-role="col-drag-handle"]'
    )!
    colHandle.dataset.show = 'true'
    setCaret(view, findText(view, '31'))
    press(view, 'F10', { altKey: true, shiftKey: true })
    await settle()

    expect(label()).toBe('Delete row')
    const live = view.dom.querySelector<HTMLElement>(
      '[data-role="col-drag-handle"]'
    )!
    expect(live.dataset.show).toBe('false')
  })

  it('leaves the focus on a control out of a shadow root', async () => {
    // prosemirror-view calls it for a view in a shadow root. jsdom has none.
    document.execCommand = () => false
    const host = document.createElement('div')
    document.body.append(host)
    const shadow = host.attachShadow({ mode: 'open' })
    const mount = document.createElement('div')
    shadow.append(mount)
    const field = document.createElement('input')
    document.body.append(field)

    const editor = Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, mount)
        ctx.set(defaultValueCtx, markdown)
      })
      .use(commonmark)
      .use(gfm)
      .use(tableBlock)
    await editor.create()
    editors.push(editor)
    const view = editor.ctx.get(editorViewCtx)
    view.focus()
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true })
    await settle()
    expect(shadow.activeElement?.getAttribute('aria-label')).toBe(
      'Align column left'
    )

    setCaret(view, findText(view, 'Alice'))
    field.focus()
    runFrame()
    expect(document.activeElement).toBe(field)
    field.remove()
    host.remove()
    Reflect.deleteProperty(document, 'execCommand')
  })

  it('keeps the buttons hidden after Escape before the mount frame', async () => {
    const view = await createFocused()
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true })
    await settle()
    pressOn(document.activeElement!, 'Escape')
    runFrame()
    await settle()

    expect(shownGroups(view)).toHaveLength(0)
    expect(
      view.dom.querySelector<HTMLElement>('[data-role="col-drag-handle"]')
        ?.dataset.show
    ).toBe('false')
  })

  it('leaves the focus on a control in the editor that an add command focused', async () => {
    const view = await createFocused()
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true, shiftKey: true })
    await settle()
    pressOn(document.activeElement!, 'Tab')
    expect(label()).toBe('Add row')

    // A control of the host in the editor, out of the table.
    const control = document.createElement('button')
    view.dom.parentElement!.append(control)
    const focus = vi.spyOn(view, 'focus')
    let done = false
    view.setProps({
      dispatchTransaction(tr) {
        view.updateState(view.state.apply(tr))
        if (done || !tr.docChanged) return
        done = true
        view.dom.append(control)
        control.focus()
      },
    })
    activate(document.activeElement)
    expect(view.state.doc.child(0).childCount).toBe(4)
    runFrame()
    expect(focus).not.toHaveBeenCalled()
    control.remove()
  })

  it('leaves the focus out of the editor when a script runs an add button', async () => {
    const view = await createFocused()
    const field = document.createElement('input')
    document.body.append(field)
    setCaret(view, findText(view, '28'))
    press(view, 'F10', { altKey: true })
    await settle()
    const addColumn = view.dom.querySelector(
      '[data-role="y-line-drag-handle"] button'
    )!

    field.focus()
    await settle()
    activate(addColumn)
    runFrame()
    expect(document.activeElement).toBe(field)
    field.remove()
  })

  // The insert makes the table view again, which removes the button.
  it('focuses the editor after a keyboard add on a button that the pointer opened', async () => {
    const view = await createFocused()
    // jsdom has no layout, so the pointer is at each edge of the cell.
    pointAt(view, findText(view, 'Bob'))
    view.dom
      .querySelector('.milkdown-table-block')!
      .firstElementChild!.dispatchEvent(
        new MouseEvent('pointermove', { bubbles: true })
      )
    await settle()
    const handle = view.dom.querySelector<HTMLElement>(
      '[data-role="x-line-drag-handle"]'
    )!
    expect(handle.dataset.show).toBe('true')
    const addRow = handle.querySelector('button')!
    addRow.focus()

    activate(addRow)
    expect(view.state.doc.child(0).childCount).toBe(4)
    expect(addRow.isConnected).toBe(false)
    runFrame()
    expect(view.hasFocus()).toBe(true)
  })

  it('takes the shortcuts from the keymap config', async () => {
    const editor = Editor.make()
      .config((ctx) => {
        ctx.set(defaultValueCtx, markdown)
        ctx.update(tableBlockKeymap.key, (prev) => ({
          ...prev,
          ColumnTools: { shortcuts: 'Mod-Alt-k' },
        }))
      })
      .use(commonmark)
      .use(gfm)
      .use(tableBlock)
    await editor.create()
    editors.push(editor)
    const view = editor.ctx.get(editorViewCtx)
    setCaret(view, findText(view, '28'))

    expect(press(view, 'F10', { altKey: true }).defaultPrevented).toBe(false)
    expect(
      press(view, 'k', { altKey: true, ctrlKey: true }).defaultPrevented
    ).toBe(true)
  })
})

describe('table block pointer hover', () => {
  function setCellRect(cell: Element, rect: DOMRectInit) {
    const domRect = {
      x: rect.x ?? 0,
      y: rect.y ?? 0,
      width: rect.width ?? 0,
      height: rect.height ?? 0,
      top: rect.y ?? 0,
      left: rect.x ?? 0,
      right: (rect.x ?? 0) + (rect.width ?? 0),
      bottom: (rect.y ?? 0) + (rect.height ?? 0),
      toJSON: () => ({}),
    } as DOMRect
    cell.getBoundingClientRect = () => domRect
  }

  function pointerMove(view: EditorView, clientX: number, clientY: number) {
    const root = view.dom.querySelector(
      '.milkdown-table-block'
    )!.firstElementChild!
    root.dispatchEvent(
      new MouseEvent('pointermove', { bubbles: true, clientX, clientY })
    )
  }

  const handleOf = (view: EditorView, role: string) =>
    view.dom.querySelector<HTMLElement>(`[data-role="${role}"]`)!

  it.each([
    ['col', 'name', 'Delete column', 'age2831'],
    ['row', 'Alice', 'Delete row', 'nameageBob31'],
  ])(
    'does not click the %s handle after a delete',
    async (axis, text, label, expected) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      const view = await createEditor()
      const cell = view.dom.querySelector(axis === 'col' ? 'th' : 'td')!
      setCellRect(cell, { x: 0, y: 0, width: 100, height: 40 })
      pointAt(view, findText(view, text))
      pointerMove(view, 50, 20)
      await vi.advanceTimersByTimeAsync(30)

      handleOf(view, `${axis}-drag-handle`).click()
      await vi.advanceTimersByTimeAsync(30)
      runFrame()
      const button = view.dom.querySelector<HTMLButtonElement>(
        `button[aria-label="${label}"]`
      )!
      const group = button.closest<HTMLElement>('.button-group')!
      button.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, cancelable: true })
      )
      expect(view.state.doc.textContent).toBe(expected)
      const shown = group.dataset.show
      const selection = view.state.selection
      const outside = vi.fn()
      window.addEventListener('click', outside)
      button.dispatchEvent(
        new MouseEvent('click', { bubbles: true, detail: 1 })
      )
      window.removeEventListener('click', outside)
      expect(group.dataset.show).toBe(shown)
      expect(view.state.selection.eq(selection)).toBe(true)
      expect(outside).toHaveBeenCalledTimes(1)
    }
  )

  it.each([
    ['col', 'name'],
    ['row', 'Alice'],
  ])(
    'keeps the %s buttons on a click in the button group',
    async (axis, text) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      const view = await createEditor()
      const cell = view.dom.querySelector(axis === 'col' ? 'th' : 'td')!
      setCellRect(cell, { x: 0, y: 0, width: 100, height: 40 })
      pointAt(view, findText(view, text))
      pointerMove(view, 50, 20)
      await vi.advanceTimersByTimeAsync(30)

      handleOf(view, `${axis}-drag-handle`).click()
      await vi.advanceTimersByTimeAsync(30)
      runFrame()
      const group = handleOf(
        view,
        `${axis}-drag-handle`
      ).querySelector<HTMLElement>('.button-group')!
      expect(group.dataset.show).toBe('true')
      const selection = view.state.selection
      const outside = vi.fn()
      window.addEventListener('click', outside)

      group.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      window.removeEventListener('click', outside)
      expect(group.dataset.show).toBe('true')
      expect(view.state.selection.eq(selection)).toBe(true)
      expect(outside).toHaveBeenCalledTimes(1)
    }
  )

  it('selects the column when an ancestor of the editor is a button group', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const view = await createEditor()
    view.dom.parentElement!.classList.add('button-group')
    const cell = view.dom.querySelector('th')!
    setCellRect(cell, { x: 0, y: 0, width: 100, height: 40 })
    pointAt(view, findText(view, 'name'))
    pointerMove(view, 50, 20)
    await vi.advanceTimersByTimeAsync(30)

    handleOf(view, 'col-drag-handle').click()
    await vi.advanceTimersByTimeAsync(30)
    runFrame()
    const group = handleOf(view, 'col-drag-handle').querySelector<HTMLElement>(
      '.button-group'
    )!
    expect(group.dataset.show).toBe('true')
  })

  it('keeps column and row handles visible near header row horizontal edges', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const view = await createEditor()
    const headerCell = view.dom.querySelector('th')!
    setCellRect(headerCell, { x: 0, y: 0, width: 100, height: 40 })
    pointAt(view, findText(view, 'name'))

    for (const clientY of [4, 36]) {
      pointerMove(view, 50, clientY)
      await vi.advanceTimersByTimeAsync(30)

      expect(handleOf(view, 'col-drag-handle').dataset.show).toBe('true')
      expect(handleOf(view, 'row-drag-handle').dataset.show).toBe('true')
      expect(handleOf(view, 'x-line-drag-handle').dataset.show).toBe('false')
      expect(handleOf(view, 'y-line-drag-handle').dataset.show).toBe('false')
    }
  })

  it('still shows line handles on header vertical edges and body horizontal edges', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const view = await createEditor()
    const headerCell = view.dom.querySelector('th')!
    const bodyCell = view.dom.querySelector('td')!
    setCellRect(headerCell, { x: 0, y: 0, width: 100, height: 40 })
    setCellRect(bodyCell, { x: 0, y: 40, width: 100, height: 40 })

    pointAt(view, findText(view, 'name'))
    pointerMove(view, 4, 20)
    await vi.advanceTimersByTimeAsync(30)
    expect(handleOf(view, 'y-line-drag-handle').dataset.show).toBe('true')
    expect(handleOf(view, 'col-drag-handle').dataset.show).toBe('false')

    pointAt(view, findText(view, 'Alice'))
    pointerMove(view, 50, 44)
    await vi.advanceTimersByTimeAsync(30)
    expect(handleOf(view, 'x-line-drag-handle').dataset.show).toBe('true')
    expect(handleOf(view, 'col-drag-handle').dataset.show).toBe('false')
  })
})
