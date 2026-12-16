import type { Ctx } from '@milkdown/ctx'

import { commandsCtx, editorViewCtx } from '@milkdown/core'
import {
  addColAfterCommand,
  addColBeforeCommand,
  addRowAfterCommand,
  addRowBeforeCommand,
  deleteSelectedCellsCommand,
  selectColCommand,
  selectRowCommand,
  setAlignCommand,
} from '@milkdown/preset-gfm'
import { TableMap } from '@milkdown/prose/tables'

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

  /// The size of this table in the state at this moment. The cached
  /// hover index can be out of date.
  const tableSize = () => {
    const pos = getPos?.()
    if (!ctx || pos == null) return null
    const table = ctx.get(editorViewCtx).state.doc.nodeAt(pos)
    if (!table) return null
    const map = TableMap.get(table)
    return { rows: map.height, cols: map.width }
  }

  /// Whether a write can follow the selection that prepares it. A
  /// listener of that selection can make the editor readonly or move the
  /// selection to another table.
  const canWriteAfterSelect = () =>
    !!ctx && ctx.get(editorViewCtx).editable && selectionIsInThisTable()

  const onAddRow = () => {
    if (!ctx) return
    const xHandle = xLineHandleRef.value
    if (!xHandle) return

    const [rowIndex] = lineHoverIndex.value!
    if (rowIndex < 0) return

    if (!ctx.get(editorViewCtx).editable) return

    const size = tableSize()
    if (!size || rowIndex > size.rows) return
    const commands = ctx.get(commandsCtx)
    const pos = (getPos?.() ?? 0) + 1
    const after = rowIndex === size.rows
    commands.call(selectRowCommand.key, {
      pos,
      index: after ? rowIndex - 1 : rowIndex,
    })
    if (!canWriteAfterSelect()) return
    commands.call(after ? addRowAfterCommand.key : addRowBeforeCommand.key)

    commands.call(selectRowCommand.key, { pos, index: rowIndex })
    xHandle.dataset.show = 'false'
  }

  const onAddCol = () => {
    if (!ctx) return
    const xHandle = xLineHandleRef.value
    if (!xHandle) return

    const [_, colIndex] = lineHoverIndex.value!
    if (colIndex < 0) return

    if (!ctx.get(editorViewCtx).editable) return

    const size = tableSize()
    if (!size || colIndex > size.cols) return
    const commands = ctx.get(commandsCtx)
    const pos = (getPos?.() ?? 0) + 1
    const after = colIndex === size.cols
    commands.call(selectColCommand.key, {
      pos,
      index: after ? colIndex - 1 : colIndex,
    })
    if (!canWriteAfterSelect()) return
    commands.call(after ? addColAfterCommand.key : addColBeforeCommand.key)

    commands.call(selectColCommand.key, { pos, index: colIndex })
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
  const refocus = () => {
    const view = ctx?.get(editorViewCtx)
    if (!view) return
    requestAnimationFrame(() => {
      if (!view.isDestroyed) view.focus()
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
