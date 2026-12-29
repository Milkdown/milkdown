import type { Node } from '@milkdown/prose/model'

import { Plugin, PluginKey } from '@milkdown/prose/state'
import { Decoration, DecorationSet } from '@milkdown/prose/view'
import { $prose } from '@milkdown/utils'

import { withMeta } from '../__internal__'
import { getColumnAligns } from '../node/table/utils/column-align'

const pluginKey = new PluginKey<DecorationSet>(
  'MILKDOWN_KEEP_TABLE_ALIGN_PLUGIN'
)

/// The paste rule makes the first row the header row when a pasted table has
/// no header cells. A body cell does not store the alignment, so the cells of
/// this row must be header cells before the parser reads them. A spreadsheet
/// writes such tables.
function keepAlignOfFirstRow(html: string) {
  if (!/<table/i.test(html) || !/text-align/i.test(html)) return html

  const { body } = new DOMParser().parseFromString(html, 'text/html')
  let changed = false
  body.querySelectorAll('table').forEach((table) => {
    const [first, second] = table.rows
    if (!first || !second || table.querySelector('th, tr[data-is-header]'))
      return

    const cells = Array.from(first.cells)
    if (!cells.some((cell) => cell.style.textAlign)) return

    for (const cell of cells) {
      const header = document.createElement('th')
      for (const { name, value } of Array.from(cell.attributes))
        header.setAttribute(name, value)
      header.append(...Array.from(cell.childNodes))
      cell.replaceWith(header)
    }
    changed = true
  })
  return changed ? body.innerHTML : html
}

/// This plugin shows each table cell with the alignment of the header cell of
/// its column. It also keeps the alignment of a pasted table that has no
/// header cells.
///
/// The alignment of a body cell is a decoration. It is not in the document,
/// so it makes no transaction, and a peer in collaboration does not get it.
export const keepTableAlignPlugin = $prose(() => {
  // `previous` is the set of the last document, mapped to `doc`. Only the
  // decorations that change are made again.
  const compute = (doc: Node, previous: DecorationSet) => {
    const old = new Map(previous.find().map((deco) => [deco.from, deco]))
    const added: Decoration[] = []

    doc.descendants((table, tablePos) => {
      if (table.type.name !== 'table') return !table.isTextblock

      const aligns = getColumnAligns(table)
      if (!aligns.some(Boolean)) return false

      table.forEach((row, rowOffset, rowIndex) => {
        if (rowIndex === 0) return
        row.forEach((cell, cellOffset, index) => {
          const align = aligns[index]
          if (!align) return

          const from = tablePos + 1 + rowOffset + 1 + cellOffset
          const to = from + cell.nodeSize
          const deco = old.get(from)
          if (deco?.to === to && deco.spec.align === align) old.delete(from)
          else
            added.push(
              Decoration.node(
                from,
                to,
                { style: `text-align: ${align}` },
                { align }
              )
            )
        })
      })
      // Tables do not nest.
      return false
    })

    return previous.remove([...old.values()]).add(doc, added)
  }

  return new Plugin<DecorationSet>({
    key: pluginKey,
    state: {
      init: (_, { doc }) => compute(doc, DecorationSet.empty),
      apply: (tr, value) =>
        tr.docChanged ? compute(tr.doc, value.map(tr.mapping, tr.doc)) : value,
    },
    props: {
      decorations: (state) => pluginKey.getState(state),
      transformPastedHTML: keepAlignOfFirstRow,
    },
  })
})

withMeta(keepTableAlignPlugin, {
  displayName: 'Prose<keepTableAlignPlugin>',
  group: 'Prose',
})
