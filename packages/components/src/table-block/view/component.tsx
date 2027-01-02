import type { Ctx } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { Selection } from '@milkdown/prose/state'
import type { EditorView } from '@milkdown/prose/view'

import {
  defineComponent,
  ref,
  type VNodeRef,
  h,
  onBeforeUnmount,
  onMounted,
  shallowRef,
  watch,
  type Ref,
} from 'vue'

import type { RenderType, TableBlockConfig } from '../config'
import type { CellIndex, DragInfo, Refs, TableBlockTools } from './types'

import { Icon } from '../../__internal__/components/icon'
import { focusIsLost } from '../../__internal__/focus-is-lost'
import { keepAlive } from '../../__internal__/keep-alive'
import { defaultTableBlockLabel } from '../config'
import { useDragHandlers } from './drag'
import { useOperation } from './operation'
import { usePointerHandlers } from './pointer'
import {
  computeColHandlePositionByIndex,
  computeRowHandlePositionByIndex,
  recoveryStateBetweenUpdate,
  showLineHandle,
} from './utils'

keepAlive(h)

type TableBlockProps = {
  view: EditorView
  ctx: Ctx
  getPos: () => number | undefined
  config: TableBlockConfig
  onMount: (div: Element) => void
  onTools: (tools: TableBlockTools) => void
  node: Ref<Node>
}

export const TableBlock = defineComponent<TableBlockProps>({
  props: {
    view: {
      type: Object,
      required: true,
    },
    ctx: {
      type: Object,
      required: true,
    },
    getPos: {
      type: Function,
      required: true,
    },
    config: {
      type: Object,
      required: true,
    },
    onMount: {
      type: Function,
      required: true,
    },
    onTools: {
      type: Function,
      required: true,
    },
    node: {
      type: Object,
      required: true,
    },
  },
  setup({ view, node, ctx, getPos, config, onMount, onTools }) {
    const rootRef = ref<HTMLElement>()
    const contentWrapperRef = ref<HTMLElement>()
    const contentWrapperFunctionRef: VNodeRef = (div) => {
      if (div == null) return
      if (div instanceof HTMLElement) {
        contentWrapperRef.value = div
        onMount(div)
      } else {
        contentWrapperRef.value = undefined
      }
    }
    const colHandleRef = ref<HTMLDivElement>()
    const rowHandleRef = ref<HTMLDivElement>()
    const xLineHandleRef = ref<HTMLDivElement>()
    const yLineHandleRef = ref<HTMLDivElement>()
    const tableWrapperRef = ref<HTMLDivElement>()
    const dragPreviewRef = ref<HTMLDivElement>()
    const hoverIndex = ref<CellIndex>([0, 0])
    const lineHoverIndex = ref<CellIndex>([-1, -1])
    const dragInfo = ref<DragInfo>()
    const keyboardTools = ref(false)
    const keyboardSelection = shallowRef<Selection>()

    const refs: Refs = {
      dragPreviewRef,
      tableWrapperRef,
      contentWrapperRef,
      yLineHandleRef,
      xLineHandleRef,
      colHandleRef,
      rowHandleRef,
      hoverIndex,
      lineHoverIndex,
      dragInfo,
      keyboardTools,
      keyboardSelection,
    }

    const { pointerLeave, pointerMove, pointerEnter } = usePointerHandlers(
      refs,
      view
    )
    const { dragRow, dragCol } = useDragHandlers(refs, ctx, getPos)
    const {
      onAddRow,
      onAddCol,
      selectCol,
      selectRow,
      deleteSelected,
      onAlign,
    } = useOperation(refs, ctx, getPos)

    // Whether the frame after the mount still shows the buttons of the
    // selection. An open or a close from the keyboard before that frame
    // decides what shows, so the frame then does nothing.
    let recoverOnMount = true
    onMounted(() => {
      requestAnimationFrame(() => {
        // Workaround: keep the popover open on a click on the select
        // column or row button.
        if (recoverOnMount && view.editable)
          recoveryStateBetweenUpdate(refs, view, node.value)
      })
    })

    const labelOf = (renderType: RenderType) => {
      const label = (config.renderLabel ?? defaultTableBlockLabel)(renderType)
      return { title: label, 'aria-label': label }
    }

    /// The column and row buttons act on `pointerdown`, which keeps the
    /// cell selection. A keyboard activation fires only a `click` with
    /// `detail` 0, so it runs the action there too.
    const press = (renderType: RenderType, run: (e: Event) => void) => ({
      ...labelOf(renderType),
      onPointerdown: run,
      onClick: (e: MouseEvent) => {
        if (e.detail === 0) run(e)
      },
    })

    /// A click on a drag handle selects its column or row. A click in
    /// the button group of the handle does not. The click still goes up,
    /// so the listeners for a click outside, such as the language picker
    /// of a code block, get it.
    const handleClick = (select: () => void) => (e: MouseEvent) => {
      const handle = e.currentTarget
      const target = e.target
      const group =
        target instanceof Element ? target.closest('.button-group') : null
      if (group && handle instanceof Element && handle.contains(group)) return
      select()
    }

    /// The buttons that show now, in the order of the focus.
    const shownButtons = () =>
      Array.from(
        rootRef.value?.querySelectorAll<HTMLButtonElement>('.handle button') ??
          []
      ).filter((button) => {
        const handle = button.closest<HTMLElement>('.handle')
        if (handle?.dataset.show !== 'true') return false
        const group = button.closest<HTMLElement>('.button-group')
        return !group || group.dataset.show === 'true'
      })

    const hideLineHandles = () => {
      for (const handle of [xLineHandleRef.value, yLineHandleRef.value])
        if (handle) handle.dataset.show = 'false'
    }

    // The number of the last open. A later open takes the buttons from
    // an open that still waits for the positions.
    let lastOpen = 0
    let lastType: 'row' | 'col' = 'col'

    /// End the use of the buttons from the keyboard. The buttons that
    /// the keyboard opened hide, so they are not in the tab order with
    /// no column or row to act on. Buttons that the pointer opened stay,
    /// the add buttons too.
    const closeTools = () => {
      if (!keyboardTools.value) return
      keyboardTools.value = false
      keyboardSelection.value = undefined
      // An open that still waits for the positions is not the last now.
      lastOpen++
      hideLineHandles()
      for (const handle of [colHandleRef.value, rowHandleRef.value]) {
        if (!handle) continue
        handle.dataset.show = 'false'
        const group = handle.querySelector<HTMLElement>('.button-group')
        if (group) group.dataset.show = 'false'
      }
    }

    /// The keyboard entry to the buttons. A pointer shows the column or
    /// row buttons with a click on a drag handle, and the add buttons
    /// with a move to a line. A keyboard cannot do the two, so this
    /// shows the buttons of one column or row together: the buttons that
    /// act on it, then the button that adds one after it.
    const openTools: TableBlockTools['open'] = (type, index) => {
      const open = ++lastOpen
      recoverOnMount = false
      lastType = type
      keyboardSelection.value = undefined
      const [rowIndex, colIndex] = index
      const groupOf = (handle?: HTMLElement) =>
        handle?.querySelector<HTMLElement>('.button-group')
      const colGroup = groupOf(colHandleRef.value)
      const rowGroup = groupOf(rowHandleRef.value)
      // The header row cannot be deleted, so it has no row buttons.
      const showRowGroup = type === 'row' && rowIndex > 0
      if (colGroup) colGroup.dataset.show = String(type === 'col')
      if (rowGroup) rowGroup.dataset.show = String(showRowGroup)
      // The other handle can show for a cell under the pointer. The
      // open moves the hover index, so that handle hides.
      const other = type === 'col' ? rowHandleRef.value : colHandleRef.value
      if (other) other.dataset.show = 'false'
      hideLineHandles()
      // The keyboard has the buttons from now, so each way out closes
      // all of them.
      keyboardTools.value = true

      const positioned =
        type === 'col'
          ? computeColHandlePositionByIndex({ refs, index: [0, colIndex] })
          : computeRowHandlePositionByIndex({ refs, index: [rowIndex, 0] })
      // The positions come later. The focus moves only if nothing
      // changed meanwhile: the selection is the one that opened the
      // buttons, and the editor still has the focus.
      const { doc, selection } = view.state
      void Promise.all([
        positioned,
        showLineHandle(refs, type, index, false),
      ]).then(() => {
        if (open !== lastOpen) {
          // This open was replaced or closed, but its add button just
          // got shown. It stays only if the last open uses it too.
          const own = type === 'col' ? yLineHandleRef : xLineHandleRef
          const inUse = keyboardTools.value && lastType === type
          if (!inUse && own.value) own.value.dataset.show = 'false'
          return
        }
        const live = view.state
        const current =
          !view.isDestroyed &&
          view.editable &&
          view.hasFocus() &&
          live.doc === doc &&
          live.selection.eq(selection)
        if (!current) {
          closeTools()
          return
        }
        const first = shownButtons()[0]
        first?.focus()
        const root = view.root as Document | ShadowRoot
        if (!first || root.activeElement !== first) closeTools()
        else keyboardSelection.value = selection
      })
    }
    onTools({ open: openTools })

    /// The buttons that the keyboard opened are for one column or row.
    /// A change of the table can move that line or put the selection on
    /// another one, so the buttons close and the editor gets the focus.
    watch(
      node,
      () => {
        if (!keyboardTools.value) return
        // The focus goes back only from a button. The host can have
        // the focus before a button gets it.
        const root = view.root as Document | ShadowRoot
        const inButtons = !!rootRef.value?.contains(root.activeElement)
        closeTools()
        if (inButtons) view.focus()
      },
      { flush: 'sync' }
    )

    /// A selection from the host can make the table view again. A
    /// button that the keyboard opened then goes with the focus on it,
    /// so the editor gets the focus on the next frame, unless the host
    /// gave it to another control.
    onBeforeUnmount(() => {
      const root = view.root as Document | ShadowRoot
      const active = root.activeElement
      if (!keyboardTools.value || !rootRef.value?.contains(active)) return
      requestAnimationFrame(() => {
        if (!view.isDestroyed && focusIsLost(view)) view.focus()
      })
    })

    /// Keys on a focused button. Tab is the key that moves between the
    /// cells of a table, so the focus stays in the buttons until Escape
    /// moves it back to the editor.
    const onKeydown = (e: KeyboardEvent) => {
      const target = e.target
      if (!(target instanceof HTMLElement) || !target.closest('.handle button'))
        return

      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        closeTools()
        view.focus()
        return
      }

      // Tab moves in a loop only in buttons that the keyboard opened.
      if (e.key !== 'Tab' || !keyboardTools.value) return
      const buttons = shownButtons()
      const current = buttons.indexOf(target as HTMLButtonElement)
      if (current < 0) return
      e.preventDefault()
      const step = e.shiftKey ? -1 : 1
      buttons[(current + step + buttons.length) % buttons.length]?.focus()
    }

    /// The add buttons that the keyboard opened hide when the focus
    /// leaves the buttons, and the pointer takes the buttons back.
    const onFocusout = (e: FocusEvent) => {
      const next = e.relatedTarget
      const inButtons =
        next instanceof Element &&
        !!rootRef.value?.contains(next) &&
        !!next.closest('.handle')
      if (!inButtons) closeTools()
    }

    return () => {
      return (
        <div
          ref={rootRef}
          onKeydown={onKeydown}
          onFocusout={onFocusout}
          onDragstart={(e) => e.preventDefault()}
          onDragover={(e) => e.preventDefault()}
          onDragleave={(e) => e.preventDefault()}
          onPointermove={pointerMove}
          onPointerleave={pointerLeave}
          onPointerenter={pointerEnter}
        >
          <div
            data-show="false"
            contenteditable="false"
            draggable="true"
            data-role="col-drag-handle"
            class="handle cell-handle"
            onDragstart={dragCol}
            onClick={handleClick(selectCol)}
            onPointerdown={(e: PointerEvent) => e.stopPropagation()}
            onPointermove={(e: PointerEvent) => e.stopPropagation()}
            ref={colHandleRef}
          >
            <Icon icon={config.renderButton('col_drag_handle')} />
            <div
              data-show="false"
              class="button-group"
              onPointermove={(e: PointerEvent) => e.stopPropagation()}
            >
              <button
                type="button"
                {...press('align_col_left', onAlign('left'))}
              >
                <Icon icon={config.renderButton('align_col_left')} />
              </button>
              <button
                type="button"
                {...press('align_col_center', onAlign('center'))}
              >
                <Icon icon={config.renderButton('align_col_center')} />
              </button>
              <button
                type="button"
                {...press('align_col_right', onAlign('right'))}
              >
                <Icon icon={config.renderButton('align_col_right')} />
              </button>
              <button type="button" {...press('delete_col', deleteSelected)}>
                <Icon icon={config.renderButton('delete_col')} />
              </button>
            </div>
          </div>
          <div
            data-show="false"
            contenteditable="false"
            draggable="true"
            data-role="row-drag-handle"
            class="handle cell-handle"
            onDragstart={dragRow}
            onClick={handleClick(selectRow)}
            onPointerdown={(e: PointerEvent) => e.stopPropagation()}
            onPointermove={(e: PointerEvent) => e.stopPropagation()}
            ref={rowHandleRef}
          >
            <Icon icon={config.renderButton('row_drag_handle')} />
            <div
              data-show="false"
              class="button-group"
              onPointermove={(e: PointerEvent) => e.stopPropagation()}
            >
              <button type="button" {...press('delete_row', deleteSelected)}>
                <Icon icon={config.renderButton('delete_row')} />
              </button>
            </div>
          </div>
          <div class="table-wrapper" ref={tableWrapperRef}>
            <div
              data-show="false"
              class="drag-preview"
              data-direction="vertical"
              ref={dragPreviewRef}
            >
              <table>
                <tbody></tbody>
              </table>
            </div>
            <div
              data-show="false"
              contenteditable="false"
              data-display-type="tool"
              data-role="x-line-drag-handle"
              class="handle line-handle"
              onPointermove={(e: PointerEvent) => e.stopPropagation()}
              ref={xLineHandleRef}
            >
              <button
                type="button"
                onClick={onAddRow}
                class="add-button"
                {...labelOf('add_row')}
              >
                <Icon icon={config.renderButton('add_row')} />
              </button>
            </div>
            <div
              data-show="false"
              contenteditable="false"
              data-display-type="tool"
              data-role="y-line-drag-handle"
              class="handle line-handle"
              onPointermove={(e: PointerEvent) => e.stopPropagation()}
              ref={yLineHandleRef}
            >
              <button
                type="button"
                onClick={onAddCol}
                class="add-button"
                {...labelOf('add_col')}
              >
                <Icon icon={config.renderButton('add_col')} />
              </button>
            </div>
            <table ref={contentWrapperFunctionRef} class="children"></table>
          </div>
        </div>
      )
    }
  },
})
