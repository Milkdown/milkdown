// The parts of a drag of a row of the table that read the layout: the
// box of a row, the place under the pointer, and the scroll at the edges
// of the area that scrolls. They keep no state between two drags.

/// The top and the bottom of a row. A row has `display: contents`, so
/// its box is the box of its cells.
export function rowBox(row: HTMLElement): { top: number; bottom: number } {
  let top = Infinity
  let bottom = -Infinity
  for (const cell of row.children) {
    const rect = cell.getBoundingClientRect()
    top = Math.min(top, rect.top)
    bottom = Math.max(bottom, rect.bottom)
  }
  if (top === Infinity) return { top: 0, bottom: 0 }
  return { top, bottom }
}

/// The place of the pointer between the rows: the index of the first
/// row whose middle is below the pointer, or the count of rows.
export function slotAt(rows: HTMLElement[], y: number): number {
  const index = rows.findIndex((row) => {
    const { top, bottom } = rowBox(row)
    return y < (top + bottom) / 2
  })
  return index < 0 ? rows.length : index
}

/// The height of the line between the rows at the place `slot`, from
/// the top of the viewport. It is in the middle of the space between
/// the two rows, or just out of the first or the last row.
export function lineAt(rows: HTMLElement[], slot: number): number {
  const above = rows[slot - 1]
  const below = rows[slot]
  if (above && below) return (rowBox(above).bottom + rowBox(below).top) / 2
  if (below) return rowBox(below).top - 1
  if (above) return rowBox(above).bottom + 1
  return 0
}

// The parent of an element, also out of a shadow root.
function parentOf(element: Element): Element | null {
  if (element.parentElement) return element.parentElement
  const root = element.getRootNode()
  return root instanceof ShadowRoot ? root.host : null
}

/// The element that scrolls an element up and down: the first parent
/// that has content to scroll, or the element that scrolls the page.
export function scrollerOf(element: Element): Element {
  const doc = element.ownerDocument
  const view = doc.defaultView
  for (let node = parentOf(element); node; node = parentOf(node)) {
    if (node === doc.documentElement || node === doc.body) break
    const overflow = view?.getComputedStyle(node).overflowY ?? ''
    if (
      /auto|scroll|overlay/.test(overflow) &&
      node.scrollHeight > node.clientHeight
    )
      return node
  }
  return doc.scrollingElement ?? doc.documentElement
}

// The size of the area at each edge where the pointer scrolls, and the
// most pixels to scroll in one frame.
const EDGE = 48
const MAX_STEP = 16
// The room for the line of a drop out of the first or the last row.
const LINE = 4

/// The pixels to scroll in one frame for a pointer at `y`: less than 0
/// near the top of the area that `scroller` shows, more than 0 near its
/// bottom, else 0. `rows` is the top of the first row and the bottom of
/// the last row: the scroll stops when the row at that end is in view,
/// with the line of a drop out of it.
export function scrollStep(
  scroller: Element,
  y: number,
  rows: { top: number; bottom: number }
): number {
  const doc = scroller.ownerDocument
  const height = doc.defaultView?.innerHeight ?? 0
  let top = 0
  let bottom = height
  if (scroller !== doc.scrollingElement && scroller !== doc.documentElement) {
    const rect = scroller.getBoundingClientRect()
    top = Math.max(top, rect.top)
    bottom = Math.min(bottom, rect.bottom)
  }
  if (bottom - top < EDGE * 3) return 0
  if (y < top + EDGE && scroller.scrollTop > 0 && rows.top - LINE < top)
    return -Math.ceil(((top + EDGE - y) / EDGE) * MAX_STEP)
  const end = scroller.scrollHeight - scroller.clientHeight
  if (
    y > bottom - EDGE &&
    scroller.scrollTop < end &&
    rows.bottom + LINE > bottom
  )
    return Math.ceil(((y - (bottom - EDGE)) / EDGE) * MAX_STEP)
  return 0
}

/// The scroll of a drag at the edges of the area that scrolls.
export interface AutoScroll {
  /// Scroll on each frame while `step` gives a speed that is not 0. Call
  /// it when the pointer moves.
  update: () => void
  stop: () => void
}

/// Make the scroll of a drag for `scroller`. `onScroll` is called after
/// each scroll, as the rows move under the pointer.
export function autoScroll(
  scroller: Element,
  step: () => number,
  onScroll: () => void
): AutoScroll {
  const view = scroller.ownerDocument.defaultView
  let frame = 0
  const tick = () => {
    frame = 0
    const delta = Math.min(MAX_STEP, Math.max(-MAX_STEP, step()))
    if (delta === 0) return
    const before = scroller.scrollTop
    scroller.scrollTop = before + delta
    if (scroller.scrollTop === before) return
    onScroll()
    frame = view?.requestAnimationFrame(tick) ?? 0
  }
  return {
    update: () => {
      if (!frame && step() !== 0) frame = view?.requestAnimationFrame(tick) ?? 0
    },
    stop: () => {
      if (frame) view?.cancelAnimationFrame(frame)
      frame = 0
    },
  }
}

/// Show the cursor of a drag on all of the page, also where the pointer
/// is out of the table. It gives the function that removes it.
export function grabCursor(element: Element): () => void {
  const doc = element.ownerDocument
  const roots = new Set<Document | ShadowRoot>([doc])
  const root = element.getRootNode()
  if (root instanceof ShadowRoot) roots.add(root)
  const styles = [...roots].map((root) => {
    const style = doc.createElement('style')
    style.textContent = '* { cursor: grabbing !important; }'
    if (root instanceof ShadowRoot) root.append(style)
    else (root.head ?? root.documentElement).append(style)
    return style
  })
  return () => {
    for (const style of styles) style.remove()
  }
}
