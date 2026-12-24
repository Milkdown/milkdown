import { $ctx } from '@milkdown/utils'

import type { AgentConfig } from './types'

import { withMeta } from './__internal__/with-meta'

/// The configuration context for the agent plugin.
///
/// By default a block reference does not count the attrs that say
/// nothing about the content: the id of a heading, which comes from its
/// text, and the marker of a list, which is only how the list is written
/// in markdown. The same default is in `diffConfig`.
export const agentConfig = $ctx<AgentConfig, 'agentConfig'>(
  {
    ignoreAttrs: {
      heading: ['id'],
      bullet_list: ['marker'],
      ordered_list: ['delimiter'],
    },
  },
  'agentConfig'
)

withMeta(agentConfig, {
  displayName: 'Ctx<agentConfig>',
  group: 'Agent',
})
