import { $ctx } from '@milkdown/utils'

import type { DiffConfig } from './types'

import { withMeta } from './__internal__/with-meta'

/// The configuration context for the diff plugin.
///
/// By default the diff leaves out the attributes that say nothing about
/// the content: the id of a heading, which comes from its text, and the
/// marker of a list, which is only how the list is written in markdown.
export const diffConfig = $ctx<DiffConfig, 'diffConfig'>(
  {
    ignoreAttrs: {
      heading: ['id'],
      bullet_list: ['marker'],
      ordered_list: ['delimiter'],
    },
  },
  'diffConfig'
)

withMeta(diffConfig, {
  displayName: 'Ctx<diffConfig>',
  group: 'Diff',
})
