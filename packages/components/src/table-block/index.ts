import type { MilkdownPlugin } from '@milkdown/ctx'

import { tableBlockConfig } from './config'
import { tableBlockKeymap } from './keymap'
import { tableBlockView } from './view'
import { tableBlockTools } from './view/tools'

export * from './view'
export * from './config'
export * from './keymap'

export const tableBlock: MilkdownPlugin[] = [
  tableBlockConfig,
  tableBlockTools,
  tableBlockView,
  tableBlockKeymap,
].flat()
