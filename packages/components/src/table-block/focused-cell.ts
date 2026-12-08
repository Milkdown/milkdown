import { Plugin, PluginKey, TextSelection } from '@milkdown/prose/state'
import { Decoration, DecorationSet } from '@milkdown/prose/view'
import { $prose } from '@milkdown/utils'

import { withMeta } from '../__internal__/meta'

/// The class on the table cell that holds the text selection.
export const TABLE_FOCUSED_CELL_CLASS = 'focused-cell'

const cellNames = new Set(['table_cell', 'table_header'])

/// Marks the table cell that holds the text selection with
/// `TABLE_FOCUSED_CELL_CLASS`, so a theme can highlight it.
export const tableBlockFocusedCell = $prose(() => {
  return new Plugin({
    key: new PluginKey('MILKDOWN_TABLE_BLOCK_FOCUSED_CELL'),
    props: {
      decorations(state) {
        const { selection } = state
        if (!(selection instanceof TextSelection)) return null

        const { $from, to } = selection
        // A selection that spans cells shares no cell.
        for (let depth = $from.sharedDepth(to); depth > 0; depth--) {
          const node = $from.node(depth)
          if (!cellNames.has(node.type.name)) continue

          const pos = $from.before(depth)
          return DecorationSet.create(state.doc, [
            Decoration.node(pos, pos + node.nodeSize, {
              class: TABLE_FOCUSED_CELL_CLASS,
            }),
          ])
        }
        return null
      },
    },
  })
})

withMeta(tableBlockFocusedCell, {
  displayName: 'Prose<table-block-focused-cell>',
  group: 'TableBlock',
})
