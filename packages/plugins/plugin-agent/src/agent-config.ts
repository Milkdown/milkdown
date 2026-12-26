import type { MilkdownPlugin } from '@milkdown/ctx'
import type { $Ctx } from '@milkdown/utils'

import { createSlice } from '@milkdown/ctx'

import type { AgentConfig } from './types'

import { withMeta } from './__internal__/with-meta'

/// The default of `AgentConfig.maxReadChars`.
export const defaultMaxReadChars = 20000

/// The default of `AgentConfig.maxWriteChars`.
export const defaultMaxWriteChars = 20000

/// Make the default configuration. Each editor gets its own object and
/// its own arrays, so a change in one editor does not reach another.
function createDefaultConfig(): AgentConfig {
  return {
    ignoreAttrs: {
      heading: ['id'],
      bullet_list: ['marker'],
      ordered_list: ['delimiter'],
    },
    maxReadChars: defaultMaxReadChars,
    maxWriteChars: defaultMaxWriteChars,
  }
}

const agentConfigSlice = createSlice<AgentConfig, 'agentConfig'>(
  createDefaultConfig(),
  'agentConfig'
)

/// The configuration context for the agent plugin.
///
/// By default a block reference does not count the attrs that say
/// nothing about the content: the id of a heading, which comes from its
/// text, and the marker of a list, which is only how the list is written
/// in markdown. The same default is in `diffConfig`.
///
/// The write tools need an editor that applies a dispatched transaction
/// at once, in `view.dispatch`, as Milkdown does by default. A write tool
/// compares the document after the dispatch with the document before
/// it. When they are the same, the tool returns `editor_locked`. Thus a
/// `dispatchTransaction` that applies a transaction later makes each
/// write look like a locked editor.
///
/// This is `$ctx` with one difference: each editor gets a new default
/// object, where `$ctx` gives the same object to all editors.
export const agentConfig: $Ctx<AgentConfig, 'agentConfig'> = Object.assign(
  ((ctx) => {
    ctx.inject(agentConfigSlice, createDefaultConfig())
    return () => () => {
      ctx.remove(agentConfigSlice)
    }
  }) satisfies MilkdownPlugin,
  { key: agentConfigSlice }
)

withMeta(agentConfig, {
  displayName: 'Ctx<agentConfig>',
  group: 'Agent',
})
