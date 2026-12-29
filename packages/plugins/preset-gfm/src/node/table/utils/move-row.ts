import type { Command } from '@milkdown/prose/state'

import { moveTableRow } from '@milkdown/prose/tables'

import { getColumnAligns } from './column-align'

/// @internal
/// Move a row, and keep the alignment of each column. `moveTableRow` moves
/// the attributes of the cells too, so a body row that becomes the header
/// row has no alignment.
export function moveRowKeepAlign(
  options: Parameters<typeof moveTableRow>[0]
): Command {
  return (state, dispatch) =>
    moveTableRow(options)(
      state,
      dispatch &&
        ((tr) => {
          const $pos = state.doc.resolve(options.pos ?? state.selection.from)
          let depth = $pos.depth
          while (depth > 0 && $pos.node(depth).type.spec.tableRole !== 'table')
            depth -= 1

          if (depth > 0) {
            const aligns = getColumnAligns($pos.node(depth))
            // The move replaces the table in place, so its start is the same.
            const start = $pos.start(depth)
            tr.doc.nodeAt(start)?.forEach((cell, offset, index) => {
              const align = aligns[index] ?? null
              if (cell.attrs.alignment !== align)
                tr.setNodeAttribute(start + 1 + offset, 'alignment', align)
            })
          }
          dispatch(tr)
        })
    )
}
