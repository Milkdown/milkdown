import type { MilkdownPlugin } from '@milkdown/ctx'

import { streamingHistoryGroup } from './history'
import {
  abortStreamingCmd,
  endStreamingCmd,
  pushChunkCmd,
  startStreamingCmd,
} from './streaming-commands'
import { streamingConfig } from './streaming-config'
import { streamingPlugin } from './streaming-plugin'

export * from './types'
export { defaultInsertStrategy } from './flush'
export { streamingConfig } from './streaming-config'
export { streamingPluginKey } from './plugin-key'
export { applyStreamingAction, streamingPlugin } from './streaming-plugin'
export {
  abortStreamingCmd,
  endStreamingCmd,
  pushChunkCmd,
  startStreamingCmd,
} from './streaming-commands'

/// The milkdown streaming plugin.
export const streaming: MilkdownPlugin[] = [
  streamingConfig,
  streamingHistoryGroup,
  streamingPlugin,
  startStreamingCmd,
  pushChunkCmd,
  endStreamingCmd,
  abortStreamingCmd,
]
