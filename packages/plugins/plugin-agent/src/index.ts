import type { MilkdownPlugin } from '@milkdown/ctx'

import { agentConfig } from './agent-config'
import { blockRefPlugin } from './block-refs'

export * from './types'
export { agentConfig } from './agent-config'
export {
  blockRefPlugin,
  getBlockRefAt,
  getBlockRefs,
  resolveBlockRef,
} from './block-refs'

/// The milkdown agent plugin.
export const agent: MilkdownPlugin[] = [agentConfig, blockRefPlugin]
