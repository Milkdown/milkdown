import type { MilkdownPlugin } from '@milkdown/ctx'

import { tableBlockConfig } from './config'
import { tableBlockFocusedCell } from './focused-cell'
import { tableBlockView } from './view'

export * from './view'
export * from './config'
export * from './focused-cell'

export const tableBlock: MilkdownPlugin[] = [
  tableBlockConfig,
  tableBlockView,
  tableBlockFocusedCell,
]
