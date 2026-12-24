import type { MilkdownPlugin } from '@milkdown/ctx'

import { agentConfig } from './agent-config'
import { blockRefPlugin } from './block-refs'
export { agentSessionCtx, createAgentSession } from './session'
import { agentSessionCtx } from './session'

export * from './types'
export { agentConfig } from './agent-config'
export { proseHistoryAdapter } from './history'
export {
  blockRefPlugin,
  getBlockRefAt,
  getBlockRefs,
  resolveBlockRef,
} from './block-refs'

/// The milkdown agent plugin.
export const agent: MilkdownPlugin[] = [
  agentConfig,
  agentSessionCtx,
  blockRefPlugin,
]
