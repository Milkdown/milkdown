import { $ctx } from '@milkdown/utils'

import { withMeta } from '../__internal__/meta'

export type RenderType =
  | 'add_row'
  | 'add_col'
  | 'delete_row'
  | 'delete_col'
  | 'align_col_left'
  | 'align_col_center'
  | 'align_col_right'
  | 'col_drag_handle'
  | 'row_drag_handle'

export interface TableBlockConfig {
  renderButton: (renderType: RenderType) => string
  /// The accessible name of a button, rendered as `title` and
  /// `aria-label`, for localization. The buttons often show only an
  /// icon, so without a name a screen reader announces nothing useful.
  /// The drag handles are not buttons and take no name. Defaults to an
  /// English name for each button.
  renderLabel?: (renderType: RenderType) => string
  /// Whether the first click in a cell selects the cell.
  /// A click in the selected cell then puts the caret in it.
  /// When `false`, a click puts the caret in the cell directly.
  /// Defaults to `true`.
  selectCellOnClick?: boolean
}

/// The English names of the buttons.
export function defaultTableBlockLabel(renderType: RenderType): string {
  switch (renderType) {
    case 'add_row':
      return 'Add row'
    case 'add_col':
      return 'Add column'
    case 'delete_row':
      return 'Delete row'
    case 'delete_col':
      return 'Delete column'
    case 'align_col_left':
      return 'Align column left'
    case 'align_col_center':
      return 'Align column center'
    case 'align_col_right':
      return 'Align column right'
    case 'col_drag_handle':
      return 'Drag column'
    case 'row_drag_handle':
      return 'Drag row'
  }
}

const defaultTableBlockConfig: TableBlockConfig = {
  selectCellOnClick: true,
  renderLabel: defaultTableBlockLabel,
  renderButton: (renderType) => {
    switch (renderType) {
      case 'add_row':
        return '+'
      case 'add_col':
        return '+'
      case 'delete_row':
        return '-'
      case 'delete_col':
        return '-'
      case 'align_col_left':
        return 'left'
      case 'align_col_center':
        return 'center'
      case 'align_col_right':
        return 'right'
      case 'col_drag_handle':
        return '='
      case 'row_drag_handle':
        return '='
    }
  },
}

export const tableBlockConfig = $ctx(
  { ...defaultTableBlockConfig },
  'tableBlockConfigCtx'
)

withMeta(tableBlockConfig, {
  displayName: 'Config<table-block>',
  group: 'TableBlock',
})
