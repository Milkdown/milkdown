import { codeBlockSchema } from '@milkdown/kit/preset/commonmark'

import { withMeta } from '../../utils'

export const blockLatexSchema = codeBlockSchema.extendSchema((prev) => {
  return (ctx) => {
    const baseSchema = prev(ctx)
    return {
      ...baseSchema,
      toMarkdown: {
        match: baseSchema.toMarkdown.match,
        runner: (state, node) => {
          const language = node.attrs.language ?? ''
          // A fence with a meta stays a fence: `$$` has no place for it.
          if (language.toLowerCase() === 'latex' && !node.attrs.meta) {
            state.addNode(
              'math',
              undefined,
              node.content.firstChild?.text || ''
            )
          } else {
            return baseSchema.toMarkdown.runner(state, node)
          }
        },
      },
    }
  }
})

withMeta(blockLatexSchema.node, {
  displayName: 'NodeSchema<blockLatex>',
  group: 'Latex',
})

withMeta(blockLatexSchema.ctx, {
  displayName: 'NodeSchemaCtx<blockLatex>',
  group: 'Latex',
})
