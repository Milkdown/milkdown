import type { EditorView } from '@milkdown/prose/view'

import { throttle } from 'lodash-es'

import type { Refs } from './types'

import {
  computeColHandlePositionByIndex,
  computeRowHandlePositionByIndex,
  findPointerIndex,
  getRelatedDOM,
  showLineHandle,
} from './utils'

function createPointerMoveHandler(
  refs: Refs,
  view?: EditorView
): (e: PointerEvent) => void {
  return throttle((e: PointerEvent) => {
    if (!view?.editable) return
    // A button that the keyboard opened has the focus. A pointer move
    // must not hide it or change the line it acts on.
    if (refs.keyboardTools.value) return
    const {
      contentWrapperRef,
      yLineHandleRef,
      xLineHandleRef,
      colHandleRef,
      rowHandleRef,
      hoverIndex,
      lineHoverIndex,
    } = refs
    const yHandle = yLineHandleRef.value
    if (!yHandle) return
    const xHandle = xLineHandleRef.value
    if (!xHandle) return
    const content = contentWrapperRef.value
    if (!content) return
    const rowHandle = rowHandleRef.value
    if (!rowHandle) return
    const colHandle = colHandleRef.value
    if (!colHandle) return

    const index = findPointerIndex(e, view)
    if (!index) return

    const dom = getRelatedDOM(contentWrapperRef, index)
    if (!dom) return

    const [rowIndex] = index
    const boundary = dom.col.getBoundingClientRect()
    const closeToBoundaryLeft = Math.abs(e.clientX - boundary.left) < 8
    const closeToBoundaryRight = Math.abs(boundary.right - e.clientX) < 8
    const closeToBoundaryTop = Math.abs(e.clientY - boundary.top) < 8
    const closeToBoundaryBottom = Math.abs(boundary.bottom - e.clientY) < 8

    const closeToHorizontalBoundary =
      rowIndex !== 0 && (closeToBoundaryTop || closeToBoundaryBottom)
    const closeToBoundary =
      closeToBoundaryLeft || closeToBoundaryRight || closeToHorizontalBoundary

    const rowButtonGroup = rowHandle.querySelector<HTMLElement>('.button-group')
    const colButtonGroup = colHandle.querySelector<HTMLElement>('.button-group')
    if (rowButtonGroup) rowButtonGroup.dataset.show = 'false'
    if (colButtonGroup) colButtonGroup.dataset.show = 'false'

    if (closeToBoundary) {
      rowHandle.dataset.show = 'false'
      colHandle.dataset.show = 'false'
      xHandle.dataset.displayType = 'tool'
      yHandle.dataset.displayType = 'tool'

      // display vertical line handle
      if (closeToBoundaryLeft || closeToBoundaryRight)
        void showLineHandle(refs, 'col', index, closeToBoundaryLeft)
      else yHandle.dataset.show = 'false'

      // display horizontal line handle
      // won't display if the row is the header row
      if (closeToHorizontalBoundary)
        void showLineHandle(refs, 'row', index, closeToBoundaryTop)
      else xHandle.dataset.show = 'false'

      return
    }

    lineHoverIndex.value = [-1, -1]

    yHandle.dataset.show = 'false'
    xHandle.dataset.show = 'false'
    rowHandle.dataset.show = 'true'
    colHandle.dataset.show = 'true'

    void computeRowHandlePositionByIndex({
      refs,
      index,
    })
    void computeColHandlePositionByIndex({
      refs,
      index,
    })
    hoverIndex.value = index
  }, 20)
}

function createPointerLeaveHandlers(refs: Refs): {
  pointerLeave: () => void
  pointerEnter: () => void
} {
  let hideTimer: ReturnType<typeof setTimeout> | undefined
  const cancelHide = () => {
    if (hideTimer === undefined) return
    clearTimeout(hideTimer)
    hideTimer = undefined
  }

  // The pointer can come back to a handle before the handles hide. The
  // handles' own pointermove does not reach the table, so the hide is
  // cancelled when the pointer enters the table again.
  const pointerEnter = cancelHide

  const pointerLeave = () => {
    const { rowHandleRef, colHandleRef, yLineHandleRef, xLineHandleRef } = refs
    cancelHide()
    hideTimer = setTimeout(() => {
      hideTimer = undefined
      if (refs.keyboardTools.value) return
      const rowHandle = rowHandleRef.value
      if (!rowHandle) return
      const colHandle = colHandleRef.value
      if (!colHandle) return
      const yHandle = yLineHandleRef.value
      if (!yHandle) return
      const xHandle = xLineHandleRef.value
      if (!xHandle) return

      rowHandle.dataset.show = 'false'
      colHandle.dataset.show = 'false'
      yHandle.dataset.show = 'false'
      xHandle.dataset.show = 'false'
    }, 200)
  }

  return { pointerLeave, pointerEnter }
}

export function usePointerHandlers(refs: Refs, view?: EditorView) {
  const pointerMove = createPointerMoveHandler(refs, view)
  const { pointerLeave, pointerEnter } = createPointerLeaveHandlers(refs)

  return {
    pointerMove,
    pointerLeave,
    pointerEnter,
  }
}
