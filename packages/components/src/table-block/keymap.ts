import type { Ctx } from '@milkdown/ctx'
import type { Command } from '@milkdown/prose/state'

import { commandsCtx } from '@milkdown/core'
import {
  selectCol,
  selectColCommand,
  selectRow,
  selectRowCommand,
} from '@milkdown/preset-gfm'
import { cellAround, CellSelection, TableMap } from '@milkdown/prose/tables'
import { $useKeymap } from '@milkdown/utils'

import { withMeta } from '../__internal__/meta'
import { findTableBlockTools } from './view/tools'

/// Select the column or row of the cell that has the selection, and move
/// the focus to its buttons. The registered select command does the
/// selection, so a host that replaces it keeps its decision: the buttons
/// open only if exactly that column or row is then the selection.
function openTools(ctx: Ctx, type: 'row' | 'col'): Command {
  return (state, dispatch, view) => {
    if (!view?.editable) return false

    const { selection } = state
    const $cell =
      selection instanceof CellSelection
        ? selection.$headCell
        : cellAround(selection.$head)
    if (!$cell) return false
    const table = $cell.node(-1)
    const start = $cell.start(-1)
    const { top, left } = TableMap.get(table).findCell($cell.pos - start)
    if (!dispatch) return true

    // The selection the stock select command makes, to compare with.
    const index = type === 'row' ? top : left
    const select = type === 'row' ? selectRow : selectCol
    const prepared = select(index, start)(state.tr).selection
    const key = type === 'row' ? selectRowCommand.key : selectColCommand.key
    ctx.get(commandsCtx).call(key, { pos: start, index })

    // The select command or a listener of it can select something else,
    // change the document or make the editor readonly. The buttons act
    // on the selection, so they open only for the line that was asked
    // for.
    const live = view.state
    const selected =
      view.editable && live.doc === state.doc && live.selection.eq(prepared)
    // The selection can make the table view again, so the view is the
    // one that is there now.
    if (selected)
      findTableBlockTools(ctx, view, start - 1)?.open(type, [top, left])
    return true
  }
}

/// Keymap for the buttons of the table block. The caret must be in a
/// table.
/// - `<Alt-F10>`: Select the column and move the focus to its buttons.
/// - `<Alt-Shift-F10>`: Select the row and move the focus to its buttons.
///
/// On a focused button, Tab and Shift-Tab move between the buttons, and
/// Escape moves the focus back to the editor.
export const tableBlockKeymap = $useKeymap('tableBlockKeymap', {
  ColumnTools: {
    shortcuts: 'Alt-F10',
    command: (ctx) => openTools(ctx, 'col'),
  },
  RowTools: {
    shortcuts: 'Alt-Shift-F10',
    command: (ctx) => openTools(ctx, 'row'),
  },
})

withMeta(tableBlockKeymap.ctx, {
  displayName: 'KeymapCtx<table-block>',
  group: 'TableBlock',
})

withMeta(tableBlockKeymap.shortcuts, {
  displayName: 'Keymap<table-block>',
  group: 'TableBlock',
})
