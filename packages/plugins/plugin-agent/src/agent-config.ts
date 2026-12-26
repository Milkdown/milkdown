import type { MilkdownPlugin } from '@milkdown/ctx'
import type { $Ctx } from '@milkdown/utils'

import { createSlice } from '@milkdown/ctx'

import type { AgentConfig } from './types'

import { withMeta } from './__internal__/with-meta'

/// The default of `AgentConfig.maxReadChars`.
export const defaultMaxReadChars = 20000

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
