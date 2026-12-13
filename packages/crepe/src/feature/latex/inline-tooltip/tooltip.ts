import { tooltipFactory } from '@milkdown/kit/plugin/tooltip'

import { withMeta } from '../../../utils'

export const inlineLatexTooltip = tooltipFactory('INLINE_LATEX')

withMeta(inlineLatexTooltip[0], {
  displayName: 'Ctx<inlineLatexTooltipSpec>',
  group: 'Latex',
})

withMeta(inlineLatexTooltip[1], {
  displayName: 'Prose<inlineLatexTooltip>',
  group: 'Latex',
})
