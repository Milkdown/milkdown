import type { Selection } from '@milkdown/prose/state'
import type { Ref } from 'vue'

export type CellIndex = [row: number, col: number]

export interface DragInfo {
  startCoords: [x: number, y: number]
  startIndex: number
  endIndex: number
  type: 'row' | 'col'
}

export interface DragContext {
  preview: HTMLDivElement
  previewRoot: HTMLTableSectionElement
  wrapper: HTMLDivElement
  content: HTMLElement
  contentRoot: HTMLTableSectionElement
  yHandle: HTMLDivElement
  xHandle: HTMLDivElement
  colHandle: HTMLDivElement
  rowHandle: HTMLDivElement
}

export interface Refs {
  dragPreviewRef: Ref<HTMLDivElement | undefined>
  tableWrapperRef: Ref<HTMLDivElement | undefined>
  contentWrapperRef: Ref<HTMLElement | undefined>
  yLineHandleRef: Ref<HTMLDivElement | undefined>
  xLineHandleRef: Ref<HTMLDivElement | undefined>
  colHandleRef: Ref<HTMLDivElement | undefined>
  rowHandleRef: Ref<HTMLDivElement | undefined>
  hoverIndex: Ref<CellIndex>
  lineHoverIndex: Ref<CellIndex>
  dragInfo: Ref<DragInfo | undefined>
  /// Whether the keyboard opened the buttons and one of them has the
  /// focus. The pointer then does not hide or move them.
  keyboardTools: Ref<boolean>
  /// The selection of the column or row that the keyboard opened the
  /// buttons for. The buttons act only on this selection.
  keyboardSelection: Ref<Selection | undefined>
}

/// The keyboard entry to the buttons of one table view.
export interface TableBlockTools {
  /// Show the column or row buttons for the cell at `index`, and move the
  /// focus to the first of them. The column or row of the cell must be
  /// the selection.
  open: (type: 'row' | 'col', index: CellIndex) => void
}
