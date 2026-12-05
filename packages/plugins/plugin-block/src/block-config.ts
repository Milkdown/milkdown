import type { Node, ResolvedPos } from '@milkdown/prose/model'

import { findParent } from '@milkdown/prose'
import { $ctx } from '@milkdown/utils'

import { withMeta } from './__internal__/with-meta'

/// @internal
export type FilterNodes = (pos: ResolvedPos, node: Node) => boolean

/// @internal
export const defaultNodeFilter: FilterNodes = (pos) => {
  const table = findParent((node) => node.type.name === 'table')(pos)
  if (table) return false

  return true
}

/// The config of the block plugin.
export interface BlockConfig {
  /// A function to filter nodes that can be dragged.
  filterNodes: FilterNodes
  /// Whether the block handle also shows in a read-only editor.
  /// A read-only editor takes no drop, so the handle then only drags a block
  /// out of the editor. `false` by default.
  showInReadonly?: boolean
}

/// A slice contains the block config.
/// Possible properties:
/// - `filterNodes`: A function to filter nodes that can be dragged.
/// - `showInReadonly`: Whether the block handle also shows in a read-only editor.
export const blockConfig = $ctx<BlockConfig, 'blockConfig'>(
  { filterNodes: defaultNodeFilter },
  'blockConfig'
)

withMeta(blockConfig, {
  displayName: 'Ctx<blockConfig>',
})
