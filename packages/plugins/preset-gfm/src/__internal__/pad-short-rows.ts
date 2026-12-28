interface TableNode {
  type: string
  children?: TableNode[]
  align?: unknown[] | null
}

// A document can add at least this number of cells, even when its tables
// have fewer cells in the source.
const MIN_PADDING_BUDGET = 10_000

function collectTables(node: TableNode, tables: TableNode[]) {
  if (node.type === 'table') {
    tables.push(node)
    return
  }
  node.children?.forEach((child) => collectTables(child, tables))
}

/// GFM lets a body row have fewer cells than the header row. The missing
/// cells are empty. Add them to the tree, because the table commands of
/// prosemirror-tables move or delete the wrong cells when a row is short.
///
/// A small input can have a wide header and many short rows, and padding
/// all of them makes a table that grows with the rows times the columns.
/// So the cells that one document can add are limited to the cells in its
/// source, or `MIN_PADDING_BUDGET` if that is more. When the limit is
/// reached, the remaining short rows stay as they are.
export function padShortRows(tree: TableNode) {
  const tables: TableNode[] = []
  collectTables(tree, tables)
  if (!tables.length) return

  let sourceCells = 0
  tables.forEach((table) =>
    table.children?.forEach((row) => {
      sourceCells += row.children?.length ?? 0
    })
  )
  let budget = Math.max(MIN_PADDING_BUDGET, sourceCells)

  for (const table of tables) {
    const width = table.align?.length ?? 0
    for (const row of table.children ?? []) {
      const cells = row.children ?? []
      const missing = width - cells.length
      if (missing <= 0) continue
      if (missing > budget) return
      budget -= missing
      row.children = [
        ...cells,
        ...Array.from({ length: missing }, (): TableNode => ({
          type: 'tableCell',
          children: [],
        })),
      ]
    }
  }
}
