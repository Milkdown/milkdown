interface TableNode {
  type: string
  children?: TableNode[]
  align?: unknown[] | null
}

// A table can add at least this number of cells, even when it has fewer
// cells in the source.
const MIN_PADDING_LIMIT = 100

function padTable(table: TableNode) {
  const rows = table.children ?? []
  const width = table.align?.length ?? 0

  let sourceCells = 0
  let missingCells = 0
  rows.forEach((row) => {
    const cells = row.children?.length ?? 0
    sourceCells += cells
    missingCells += Math.max(0, width - cells)
  })
  if (missingCells === 0) return
  if (missingCells > Math.max(MIN_PADDING_LIMIT, sourceCells)) return

  rows.forEach((row) => {
    const cells = row.children ?? []
    if (cells.length >= width) return
    row.children = [
      ...cells,
      ...Array.from({ length: width - cells.length }, (): TableNode => ({
        type: 'tableCell',
        children: [],
      })),
    ]
  })
}

/// GFM lets a body row have fewer cells than the header row. The missing
/// cells are empty. Add them to the tree, because the table commands of
/// prosemirror-tables move or delete the wrong cells when a row is short.
///
/// A small input can have a wide header and many short rows, and padding
/// all of them makes a table that grows with the rows times the columns.
/// So a table is padded only when the cells it adds are not more than the
/// cells in its source, or `MIN_PADDING_LIMIT` if that is more. Otherwise
/// all its rows stay as they are.
///
/// The result of a table depends only on that table. The serializer parses
/// one block again to check that its source is still correct, so a table
/// must parse the same with or without the rest of the document.
export function padShortRows(node: TableNode) {
  if (node.type === 'table') {
    padTable(node)
    return
  }
  node.children?.forEach(padShortRows)
}
