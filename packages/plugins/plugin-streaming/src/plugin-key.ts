import { PluginKey } from '@milkdown/prose/state'

import type { StreamingState } from './types'

/// The plugin key for accessing streaming state.
export const streamingPluginKey = new PluginKey<StreamingState | null>(
  'MILKDOWN_STREAMING'
)
