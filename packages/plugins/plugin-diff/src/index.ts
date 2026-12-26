import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  acceptAllDiffsCmd,
  acceptDiffChunkCmd,
  acceptDiffRangeCmd,
  clearDiffReviewCmd,
  rejectDiffChunkCmd,
  rejectDiffRangeCmd,
  startDiffReviewCmd,
  startDiffReviewFromDocCmd,
} from './diff-commands'
import { diffConfig } from './diff-config'
import { diffPlugin } from './diff-plugin'

export * from './types'
export { diffConfig } from './diff-config'
export { isPlaceholderBlock } from './__internal__/trailing-placeholder'
export { computeDocDiff } from '@milkdown/prose'
export type {
  ComputeDocDiffOptions,
  ComputeDiffRange,
  DiffIgnoreAttrs,
} from '@milkdown/prose'
export {
  diffPlugin,
  diffPluginKey,
  getPendingChanges,
  getPendingUnits,
  isChangeRejected,
} from './diff-plugin'
export {
  acceptableRange,
  computeAcceptedDoc,
  acceptAllDiffsCmd,
  acceptDiffChunkCmd,
  acceptDiffRangeCmd,
  clearDiffReviewCmd,
  rejectDiffChunkCmd,
  rejectDiffRangeCmd,
  startDiffReviewCmd,
  startDiffReviewFromDocCmd,
} from './diff-commands'

/// The milkdown diff plugin.
export const diff: MilkdownPlugin[] = [
  diffConfig,
  diffPlugin,
  startDiffReviewCmd,
  startDiffReviewFromDocCmd,
  acceptDiffChunkCmd,
  acceptDiffRangeCmd,
  rejectDiffChunkCmd,
  rejectDiffRangeCmd,
  acceptAllDiffsCmd,
  clearDiffReviewCmd,
]
