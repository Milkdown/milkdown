import type { MilkdownPlugin } from '@milkdown/ctx'

import { listItemBlockConfig } from './config'
import { listItemBlockView, listItemPointerSelection } from './view'

export * from './component'
export * from './config'
export * from './ordered-label'
export { listItemBlockView } from './view'

export const listItemBlockComponent: MilkdownPlugin[] = [
  listItemBlockConfig,
  listItemPointerSelection,
  listItemBlockView,
]
