import type { Ctx } from '@milkdown/ctx'
import type { EditorState } from '@milkdown/prose/state'

import { commandsCtx, editorViewCtx } from '@milkdown/core'
import {
  addColAfterCommand,
  addColBeforeCommand,
  addRowAfterCommand,
  addRowBeforeCommand,
  deleteSelectedCellsCommand,
  selectCol as selectColIn,
  selectColCommand,
  selectRow as selectRowIn,
  selectRowCommand,
  setAlignCommand,
} from '@milkdown/preset-gfm'
import { CellSelection, TableMap } from '@milkdown/prose/tables'

import type { Refs } from './types'

import { focusIsLost } from '../../__internal__/focus-is-lost'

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

  /// The table of this view in `state`, if it is still there.
  const tableIn = (state: EditorState) => {
    const pos = getPos?.()
    if (pos == null) return null
    const table = state.doc.nodeAt(pos)
    if (!table || table.type.name !== 'table') return null
    return { start: pos + 1, map: TableMap.get(table) }
  }

  /// Add a row or column at the line `index` of this table, and select
  /// it. The registered select and add commands do the work on the live
  /// state, so a host that replaces them keeps its decision, its view and
  /// its transaction. The add command runs only if the selection is
  /// exactly the line next to `index` and the document is the same: the
  /// select command or a listener of it can select something else, change
  /// the document or make the editor readonly.
  const insertLine = (type: 'row' | 'col', index: number) => {
    if (!ctx) return false
    const view = ctx.get(editorViewCtx)
    if (!view.editable) return false
    const { state } = view
    const table = tableIn(state)
    if (!table) return false
    const count = type === 'row' ? table.map.height : table.map.width
    if (index < 0 || index > count) return false

    const after = index === count
    const lineIndex = after ? index - 1 : index
    const select = type === 'row' ? selectRowIn : selectColIn
    const selectKey =
      type === 'row' ? selectRowCommand.key : selectColCommand.key
    // The selection the stock select command makes, to compare with.
    const prepared = select(lineIndex, table.start)(state.tr).selection
    if (!(prepared instanceof CellSelection)) return false
    const commands = ctx.get(commandsCtx)
    commands.call(selectKey, { pos: table.start, index: lineIndex })

    const live = view.state
    if (
      !view.editable ||
      live.doc !== state.doc ||
      !live.selection.eq(prepared)
    )
      return false

    const key =
      type === 'row'
        ? after
          ? addRowAfterCommand.key
          : addRowBeforeCommand.key
        : after
          ? addColAfterCommand.key
          : addColBeforeCommand.key
    if (!commands.call(key)) return false

    // Select the new line in the table as it is now.
    const inserted = tableIn(view.state)
    if (inserted) commands.call(selectKey, { pos: inserted.start, index })
    return true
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

  /// Whether the selection is one that the buttons can act on: in the
  /// table of this view, and the one that the keyboard opened them for. The column and
  /// row buttons act on the selection, and the host can move it to
  /// another table while a button of this one keeps the focus.
  const selectionIsInThisTable = () => {
    if (!ctx) return false
    const pos = getPos?.()
    if (pos == null) return false
    const { state } = ctx.get(editorViewCtx)
    const { selection } = state
    // Buttons that the keyboard opened are for one column or row.
    const opened = refs.keyboardSelection?.value
    if (opened && !selection.eq(opened)) return false
    const table = state.doc.nodeAt(pos)
    if (!table) return false
    return selection.from > pos && selection.to < pos + table.nodeSize
  }

  /// The control that has the focus, and whether it is out of the
  /// editor. A command can remove the control from the document, so the
  /// place is read before the commands run.
  const focusOrigin = () => {
    const view = ctx?.get(editorViewCtx)
    if (!view) return undefined
    const element = (view.root as Document | ShadowRoot).activeElement
    const inEditor = element != null && view.dom.contains(element)
    return { element, outside: !inEditor && !focusIsLost(view) }
  }

  /// Focus the editor view again on the next frame. The view is the one
  /// of this press: the editor can be destroyed or recreated before then.
  /// It does not take the focus back from another control: one out of
  /// the editor that the host moved the focus to, in a command or before
  /// the frame, or a button that a later shortcut opened. With `origin`,
  /// the focus before the commands, a control in the editor that a
  /// command moved the focus to keeps it too.
  const refocus = (origin?: ReturnType<typeof focusOrigin>) => {
    const view = ctx?.get(editorViewCtx)
    if (!view) return
    const root = view.root as Document | ShadowRoot
    const before = root.activeElement
    const inEditor = before != null && view.dom.contains(before)
    const moved =
      origin === undefined
        ? !inEditor
        : before != null && before !== origin.element
    // A script can run a button while a control out of the editor has
    // the focus. That control keeps it.
    if (origin?.outside) return
    if (moved && !focusIsLost(view)) return
    requestAnimationFrame(() => {
      if (view.isDestroyed) return
      const now = root.activeElement
      if (focusIsLost(view) || (now != null && now === before)) view.focus()
    })
  }

  /// After an add button ran from the keyboard. The insert makes the
  /// table view again, so the editor gets the focus. A refused insert
  /// leaves the focus on the button, if the button is still there: the
  /// select command can also make the view again.
  const afterKeyboardAdd = (
    inserted: boolean,
    origin?: ReturnType<typeof focusOrigin>
  ) => {
    const view = ctx?.get(editorViewCtx)
    if (!view) return
    if (inserted || focusIsLost(view)) refocus(origin)
  }

  const onAddRow = (e?: MouseEvent) => {
    const xHandle = xLineHandleRef.value
    if (!xHandle) return

    const origin = focusOrigin()
    const [rowIndex] = lineHoverIndex.value!
    const inserted = insertLine('row', rowIndex)
    if (inserted) xHandle.dataset.show = 'false'
    if (e?.detail === 0) afterKeyboardAdd(inserted, origin)
  }

  const onAddCol = (e?: MouseEvent) => {
    const origin = focusOrigin()
    const [_, colIndex] = lineHoverIndex.value!
    const inserted = insertLine('col', colIndex)
    if (e?.detail === 0) afterKeyboardAdd(inserted, origin)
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
