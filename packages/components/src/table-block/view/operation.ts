import type { Ctx } from '@milkdown/ctx'

import { commandsCtx, editorViewCtx } from '@milkdown/core'
import {
  addRowWithAlignment,
  deleteSelectedCellsCommand,
  selectCol as selectColIn,
  selectColCommand,
  selectRow as selectRowIn,
  selectRowCommand,
  setAlignCommand,
} from '@milkdown/preset-gfm'
import {
  addColumn,
  CellSelection,
  TableMap,
  type TableRect,
} from '@milkdown/prose/tables'

import type { Refs } from './types'

export function useOperation(
  refs: Refs,
  ctx?: Ctx,
  getPos?: () => number | undefined
) {
  const {
    xLineHandleRef,
    colHandleRef,
    rowHandleRef,
    hoverIndex,
    lineHoverIndex,
  } = refs

  /// Add a row or column at the line `index` of this table, and select
  /// it. It is one transaction on the document of the view, so a listener
  /// cannot move the target between the steps, and the cached index is
  /// checked against the table as it is now. No state is applied before
  /// the dispatch, so no plugin sees a state the view never takes.
  const insertLine = (type: 'row' | 'col', index: number) => {
    if (!ctx) return false
    const view = ctx.get(editorViewCtx)
    if (!view.editable) return false
    const tablePos = getPos?.()
    if (tablePos == null) return false
    const { state } = view
    const table = state.doc.nodeAt(tablePos)
    if (!table || table.type.name !== 'table') return false

    const map = TableMap.get(table)
    const count = type === 'row' ? map.height : map.width
    if (index < 0 || index > count) return false

    const tableStart = tablePos + 1
    const rect: TableRect = {
      map,
      table,
      tableStart,
      left: 0,
      top: 0,
      right: map.width,
      bottom: map.height,
    }
    const tr = state.tr
    if (type === 'row') addRowWithAlignment(ctx, tr, rect, index)
    else addColumn(tr, rect, index)

    const select = type === 'row' ? selectRowIn : selectColIn
    select(index, tableStart)(tr)
    if (!(tr.selection instanceof CellSelection)) return false
    view.dispatch(tr)
    return true
  }

  const onAddRow = () => {
    const xHandle = xLineHandleRef.value
    if (!xHandle) return

    const [rowIndex] = lineHoverIndex.value!
    if (!insertLine('row', rowIndex)) return
    xHandle.dataset.show = 'false'
  }

  const onAddCol = () => {
    const [_, colIndex] = lineHoverIndex.value!
    insertLine('col', colIndex)
  }

  const selectCol = () => {
    if (!ctx) return
    const [_, colIndex] = hoverIndex.value!
    const commands = ctx.get(commandsCtx)
    const pos = (getPos?.() ?? 0) + 1
    commands.call(selectColCommand.key, { pos, index: colIndex })
    const buttonGroup =
      colHandleRef.value?.querySelector<HTMLElement>('.button-group')
    if (buttonGroup)
      buttonGroup.dataset.show =
        buttonGroup.dataset.show === 'true' ? 'false' : 'true'
  }

  const selectRow = () => {
    if (!ctx) return
    const [rowIndex, _] = hoverIndex.value!
    const commands = ctx.get(commandsCtx)
    const pos = (getPos?.() ?? 0) + 1
    commands.call(selectRowCommand.key, { pos, index: rowIndex })
    const buttonGroup =
      rowHandleRef.value?.querySelector<HTMLElement>('.button-group')
    if (buttonGroup && rowIndex > 0)
      buttonGroup.dataset.show =
        buttonGroup.dataset.show === 'true' ? 'false' : 'true'
  }

  /// Whether the selection is in the table of this view. The column and
  /// row buttons act on the selection, and the host can move it to
  /// another table while a button of this one keeps the focus.
  const selectionIsInThisTable = () => {
    if (!ctx) return false
    const pos = getPos?.()
    if (pos == null) return false
    const { state } = ctx.get(editorViewCtx)
    const { selection } = state
    const table = state.doc.nodeAt(pos)
    if (!table) return false
    return selection.from > pos && selection.to < pos + table.nodeSize
  }

  /// Focus the editor view again on the next frame. The view is the one
  /// of this press: the editor can be destroyed or recreated before then.
  /// It does not take the focus back from a control the host moved it to
  /// meanwhile.
  const refocus = () => {
    const view = ctx?.get(editorViewCtx)
    if (!view) return
    const root = view.root as Document | ShadowRoot
    const before = root.activeElement
    requestAnimationFrame(() => {
      if (view.isDestroyed) return
      const now = root.activeElement
      const moved =
        now != null &&
        now !== before &&
        now !== view.dom.ownerDocument.body &&
        !view.dom.contains(now)
      if (!moved) view.focus()
    })
  }

  const deleteSelected = (e: Event) => {
    if (!ctx) return

    if (!ctx.get(editorViewCtx).editable) return

    e.preventDefault()
    e.stopPropagation()
    if (!selectionIsInThisTable()) return
    const commands = ctx.get(commandsCtx)
    commands.call(deleteSelectedCellsCommand.key)
    refocus()
  }

  const onAlign = (direction: 'left' | 'center' | 'right') => (e: Event) => {
    if (!ctx) return

    if (!ctx.get(editorViewCtx).editable) return

    e.preventDefault()
    e.stopPropagation()
    if (!selectionIsInThisTable()) return
    const commands = ctx.get(commandsCtx)
    commands.call(setAlignCommand.key, direction)
    refocus()
  }

  return {
    onAddRow,
    onAddCol,
    selectCol,
    selectRow,
    deleteSelected,
    onAlign,
  }
}
