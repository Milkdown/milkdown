import type { SliceType } from '@milkdown/ctx'
import type { PluginKey, PluginSpec } from '@milkdown/prose/state'
import type { $Ctx, $Prose } from '@milkdown/utils'

import type { BlockConfig } from './block-config'
import type { BlockService } from './block-service'

import { blockConfig } from './block-config'
import {
  blockPlugin,
  blockPluginKey,
  blockService,
  blockServiceInstance,
  blockSpec,
} from './block-plugin'

export * from './block-plugin'
export * from './block-provider'
export * from './block-service'
export * from './block-config'
export * from './types'

/// @internal
export type BlockPlugin = [
  $Ctx<PluginSpec<any>, 'blockSpec'>,
  $Ctx<BlockConfig, 'blockConfig'>,
  $Ctx<() => BlockService, 'blockService'>,
  $Ctx<BlockService, 'blockServiceInstance'>,
  $Prose,
] & {
  key: SliceType<PluginSpec<any>, 'blockSpec'>
  /// Get the key of the prosemirror plugin. All editors share this key.
  /// It is not in effect if the spec sets its own `key`.
  pluginKey: () => PluginKey
}

/// All plugins exported by this package.
export const block = [
  blockSpec,
  blockConfig,
  blockService,
  blockServiceInstance,
  blockPlugin,
] as BlockPlugin
block.key = blockSpec.key
block.pluginKey = () => blockPluginKey
