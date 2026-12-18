import type { MilkdownPlugin } from '@milkdown/ctx'

import { tableBlockConfig } from './config'
import { tableBlockKeymap } from './keymap'
import { tableBlockView } from './view'

export * from './view'
export * from './config'
export * from './keymap'

export const tableBlock: MilkdownPlugin[] = [
  tableBlockConfig,
  tableBlockView,
  tableBlockKeymap,
].flat()
