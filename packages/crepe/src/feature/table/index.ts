import {
  defaultTableBlockLabel,
  tableBlock,
  tableBlockConfig,
} from '@milkdown/kit/component/table-block'

import type { DefineFeature } from '../shared'

import { crepeFeatureConfig } from '../../core/slice'
import {
  alignCenterIcon,
  alignLeftIcon,
  alignRightIcon,
  dragHandleIcon,
  plusIcon,
  removeIcon,
} from '../../icons'
import { CrepeFeature } from '../index'

interface TableConfig {
  addRowIcon: string
  addColIcon: string
  deleteRowIcon: string
  deleteColIcon: string
  alignLeftIcon: string
  alignCenterIcon: string
  alignRightIcon: string
  colDragHandleIcon: string
  rowDragHandleIcon: string
  /// Accessible names of the buttons, for localization. Each name
  /// defaults to its English label.
  addRowLabel: string
  addColLabel: string
  deleteRowLabel: string
  deleteColLabel: string
  alignLeftLabel: string
  alignCenterLabel: string
  alignRightLabel: string
  /// Whether the first click in a cell selects the cell instead of putting
  /// the caret in it. Defaults to `true`.
  selectCellOnClick: boolean
}

export type TableFeatureConfig = Partial<TableConfig>

export const table: DefineFeature<TableFeatureConfig> = (editor, config) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.Table))
    .config((ctx) => {
      ctx.update(tableBlockConfig.key, (defaultConfig) => ({
        ...defaultConfig,
        selectCellOnClick:
          config?.selectCellOnClick ?? defaultConfig.selectCellOnClick,
        renderLabel: (renderType) => {
          const fallback = defaultConfig.renderLabel ?? defaultTableBlockLabel
          switch (renderType) {
            case 'add_row':
              return config?.addRowLabel ?? fallback(renderType)
            case 'add_col':
              return config?.addColLabel ?? fallback(renderType)
            case 'delete_row':
              return config?.deleteRowLabel ?? fallback(renderType)
            case 'delete_col':
              return config?.deleteColLabel ?? fallback(renderType)
            case 'align_col_left':
              return config?.alignLeftLabel ?? fallback(renderType)
            case 'align_col_center':
              return config?.alignCenterLabel ?? fallback(renderType)
            case 'align_col_right':
              return config?.alignRightLabel ?? fallback(renderType)
            default:
              return fallback(renderType)
          }
        },
        renderButton: (renderType) => {
          switch (renderType) {
            case 'add_row':
              return config?.addRowIcon ?? plusIcon
            case 'add_col':
              return config?.addColIcon ?? plusIcon
            case 'delete_row':
              return config?.deleteRowIcon ?? removeIcon
            case 'delete_col':
              return config?.deleteColIcon ?? removeIcon
            case 'align_col_left':
              return config?.alignLeftIcon ?? alignLeftIcon
            case 'align_col_center':
              return config?.alignCenterIcon ?? alignCenterIcon
            case 'align_col_right':
              return config?.alignRightIcon ?? alignRightIcon
            case 'col_drag_handle':
              return config?.colDragHandleIcon ?? dragHandleIcon
            case 'row_drag_handle':
              return config?.rowDragHandleIcon ?? dragHandleIcon
          }
        },
      }))
    })
    .use(tableBlock)
}
