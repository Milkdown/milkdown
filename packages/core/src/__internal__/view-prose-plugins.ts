import type { Plugin } from '@milkdown/prose/state'

import { createSlice } from '@milkdown/ctx'

/// @internal
/// The ProseMirror plugins that the view plugin gives to the state. They
/// go before the plugins of `prosePluginsCtx`.
export const viewProsePluginsCtx = createSlice(
  [] as Plugin[],
  'viewProsePlugins'
)
