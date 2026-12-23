import type { Node } from '@milkdown/prose/model'
import type { EditorView } from '@milkdown/prose/view'
import type { Ref } from 'vue'

import { computePosition, offset } from '@floating-ui/dom'
import { findParent } from '@milkdown/prose'
import { CellSelection, findTable } from '@milkdown/prose/tables'

import type { CellIndex, Refs } from './types'

function findNodeIndex(parent: Node, child: Node) {
  for (let i = 0; i < parent.childCount; i++) {
    if (parent.child(i) === child) return i
  }
  return -1
}

export function findPointerIndex(
  event: PointerEvent,
  view?: EditorView
): CellIndex | undefined {
  if (!view) return

  try {
    const posAtCoords = view.posAtCoords({
      left: event.clientX,
      top: event.clientY,
    })
    if (!posAtCoords) return
    const pos = posAtCoords?.inside
    if (pos == null || pos < 0) return

    const $pos = view.state.doc.resolve(pos)
    const node = view.state.doc.nodeAt(pos)
    if (!node) return

    const cellType = ['table_cell', 'table_header']
    const rowType = ['table_row', 'table_header_row']

    const cell = cellType.includes(node.type.name)
      ? node
      : findParent((node) => cellType.includes(node.type.name))($pos)?.node
    const row = findParent((node) => rowType.includes(node.type.name))(
      $pos
    )?.node
    const table = findParent((node) => node.type.name === 'table')($pos)?.node
    if (!cell || !row || !table) return

    const columnIndex = findNodeIndex(row, cell)
    const rowIndex = findNodeIndex(table, row)

    return [rowIndex, columnIndex]
  } catch {
    return undefined
  }
}

/// The CSS zoom that applies to the inline styles of `element`.
/// `getBoundingClientRect` and pointer events give zoomed pixels, but an
/// inline style takes pixels before the zoom. Divide by this value before
/// you put a measured size in a style of `element`.
///
/// The zoom comes from the parent of `element`. An element with
/// `display: none` has no box and always gives 1, and the drag preview is
/// hidden when its size is measured.
///
/// Some browsers do not have `currentCSSZoom`, for example WebKit on Linux.
/// Then the zoom is the rendered size of the parent divided by its layout
/// size. This value also includes a `transform: scale()` on an ancestor.
/// CSS zoom is the same on the two axes. If the two axes do not agree, for
/// example with `transform: scaleX(2)` or a rotation, the result is 1.
export function getCSSZoom(element: Element): number {
  const target = element.parentElement ?? element
  const cssZoom: number | undefined = target.currentCSSZoom
  if (cssZoom !== undefined) return cssZoom

  if (!(target instanceof HTMLElement)) return 1
  const { offsetWidth, offsetHeight } = target
  if (offsetWidth === 0 || offsetHeight === 0) return 1
  const rect = target.getBoundingClientRect()
  const zoomX = rect.width / offsetWidth
  const zoomY = rect.height / offsetHeight
  // The offset sizes are rounded, so allow a small difference.
  if (!Number.isFinite(zoomX) || zoomX <= 0) return 1
  if (Math.abs(zoomX - zoomY) > 0.05) return 1
  return zoomX
}

export function getRelatedDOM(
  contentWrapperRef: Ref<HTMLElement | undefined>,
  [rowIndex, columnIndex]: CellIndex
) {
  const content = contentWrapperRef.value
  if (!content) return
  const rows = content.querySelectorAll('tr')
  const row = rows[rowIndex]
  if (!row) return

  const firstRow = rows[0]
  if (!firstRow) return

  const headerCol = firstRow.children[columnIndex]
  if (!headerCol) return

  const col = row.children[columnIndex]
  if (!col) return

  return {
    row,
    col,
    headerCol,
  }
}

export function recoveryStateBetweenUpdate(
  refs: Refs,
  view?: EditorView,
  node?: Node
) {
  if (!node) return
  if (!view) return
  const { selection } = view.state
  if (!(selection instanceof CellSelection)) return

  const { $from } = selection
  const table = findTable($from)
  if (!table || table.node !== node) return

  if (selection.isColSelection()) {
    const { $head } = selection
    const colIndex = $head.index($head.depth - 1)
    void computeColHandlePositionByIndex({
      refs,
      index: [0, colIndex],
      before: (handleDOM) => {
        handleDOM
          .querySelector('.button-group')
          ?.setAttribute('data-show', 'true')
      },
    })
    return
  }
  if (selection.isRowSelection()) {
    const { $head } = selection
    const rowNode = findParent(
      (node) =>
        node.type.name === 'table_row' || node.type.name === 'table_header_row'
    )($head)
    if (!rowNode) return
    const rowIndex = findNodeIndex(table.node, rowNode.node)
    void computeRowHandlePositionByIndex({
      refs,
      index: [rowIndex, 0],
      before: (handleDOM) => {
        if (rowIndex > 0)
          handleDOM
            .querySelector('.button-group')
            ?.setAttribute('data-show', 'true')
      },
    })
  }
}

interface ComputeHandlePositionByIndexProps {
  refs: Refs
  index: CellIndex
  before?: (handleDOM: HTMLDivElement) => void
  after?: (handleDOM: HTMLDivElement) => void
}

export function computeColHandlePositionByIndex({
  refs,
  index,
  before,
  after,
}: ComputeHandlePositionByIndexProps): Promise<void> {
  const { contentWrapperRef, colHandleRef, hoverIndex } = refs
  const colHandle = colHandleRef.value
  if (!colHandle) return Promise.resolve()

  hoverIndex.value = index
  const dom = getRelatedDOM(contentWrapperRef, index)
  if (!dom) return Promise.resolve()
  const { headerCol: col } = dom
  colHandle.dataset.show = 'true'
  if (before) before(colHandle)
  return computePosition(col, colHandle, { placement: 'top' })
    .then(({ x, y }) => {
      Object.assign(colHandle.style, {
        left: `${x}px`,
        top: `${y}px`,
      })
      if (after) after(colHandle)
    })
    .catch(console.error)
}

export function computeRowHandlePositionByIndex({
  refs,
  index,
  before,
  after,
}: ComputeHandlePositionByIndexProps): Promise<void> {
  const { contentWrapperRef, rowHandleRef, hoverIndex } = refs
  const rowHandle = rowHandleRef.value
  if (!rowHandle) return Promise.resolve()

  hoverIndex.value = index
  const dom = getRelatedDOM(contentWrapperRef, index)
  if (!dom) return Promise.resolve()
  const { row } = dom
  rowHandle.dataset.show = 'true'
  if (before) before(rowHandle)
  return computePosition(row, rowHandle, { placement: 'left' })
    .then(({ x, y }) => {
      Object.assign(rowHandle.style, {
        left: `${x}px`,
        top: `${y}px`,
      })
      if (after) after(rowHandle)
    })
    .catch(console.error)
}

/// Show the line handle with the add button at an edge of the cell at
/// `index`: the column line at the left or right edge, the row line at the
/// top or bottom edge. `before` selects the left or top edge. The add
/// button then inserts at that line.
export function showLineHandle(
  refs: Refs,
  type: 'row' | 'col',
  index: CellIndex,
  before: boolean
): Promise<void> {
  const { contentWrapperRef, xLineHandleRef, yLineHandleRef, lineHoverIndex } =
    refs
  const content = contentWrapperRef.value
  const handle = type === 'row' ? xLineHandleRef.value : yLineHandleRef.value
  const dom = getRelatedDOM(contentWrapperRef, index)
  if (!content || !handle || !dom) return Promise.resolve()

  const [rowIndex, colIndex] = index
  const contentBoundary = content.getBoundingClientRect()
  handle.dataset.displayType = 'tool'
  const handleBoundary = handle.getBoundingClientRect()
  const zoom = getCSSZoom(handle)

  if (type === 'col') {
    lineHoverIndex.value[1] = before ? colIndex : colIndex + 1
    return computePosition(dom.col, handle, {
      placement: before ? 'left' : 'right',
      middleware: [offset(before ? (-1 * handleBoundary.width) / zoom : 0)],
    })
      .then(({ x }) => {
        handle.dataset.show = 'true'
        Object.assign(handle.style, {
          height: `${contentBoundary.height / zoom}px`,
          left: `${x}px`,
        })
      })
      .catch(console.error)
  }

  lineHoverIndex.value[0] = before ? rowIndex : rowIndex + 1
  return computePosition(dom.row, handle, {
    placement: before ? 'top' : 'bottom',
    middleware: [offset(before ? (-1 * handleBoundary.height) / zoom : 0)],
  })
    .then(({ y }) => {
      handle.dataset.show = 'true'
      Object.assign(handle.style, {
        width: `${contentBoundary.width / zoom}px`,
        top: `${y}px`,
      })
    })
    .catch(console.error)
}

/// Whether no control has the focus: the focus is on the body, or on
/// nothing. With the editor in a shadow root, the root has no active
/// element also when a control out of the root has the focus, so the
/// document decides.
export function focusIsLost(view: EditorView) {
  const doc = view.dom.ownerDocument
  const active = doc.activeElement
  if (active == null || active === doc.body) return true
  const root = view.root
  return 'host' in root && active === root.host && root.activeElement == null
}
