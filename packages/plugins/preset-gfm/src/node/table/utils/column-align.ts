import type { Node } from '@milkdown/prose/model'

/// @internal
/// Get the alignment of each column of a table. The header cell of the
/// column holds it.
export function getColumnAligns(table: Node): (string | null)[] {
  return (
    table.firstChild?.children.map((cell) => cell.attrs.alignment ?? null) ?? []
  )
}

/// @internal
/// Write the alignment of each column to the body cells of the DOM of a
/// table.
export function alignBodyCells(dom: HTMLElement, table: Node) {
  const aligns = getColumnAligns(table)
  dom.querySelectorAll('td').forEach((cell) => {
    const align = aligns[cell.cellIndex]
    if (align) cell.style.textAlign = align
  })
}
