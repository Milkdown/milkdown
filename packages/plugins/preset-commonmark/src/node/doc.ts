import { $nodeSchema } from '@milkdown/utils'

import { withMeta } from '../__internal__'

/// The top-level document node.
/// A plugin can change this node with `ctx.update(docSchema.key, …)` in its
/// setup phase. Use that plugin after the preset.
export const docSchema = $nodeSchema('doc', () => ({
  content: 'block+',
  parseMarkdown: {
    match: ({ type }) => type === 'root',
    runner: (state, node, type) => {
      state.injectRoot(node, type)
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'doc',
    runner: (state, node) => {
      // The last empty paragraph of a document is the typing area, not
      // content. Skip it so it does not serialize as a placeholder. See
      // `paragraphSchema`. Selections and ranged reads keep a real
      // trailing empty paragraph through `state.keepTrailingEmpty`.
      const last = node.childCount > 0 ? node.child(node.childCount - 1) : null
      const content =
        !state.keepTrailingEmpty &&
        last?.type.name === 'paragraph' &&
        last.content.size === 0
          ? node.content.cut(0, node.content.size - last.nodeSize)
          : node.content
      state.injectRoot('root', content)
    },
  },
}))

withMeta(docSchema.node, {
  displayName: 'NodeSchema<doc>',
  group: 'Doc',
})
withMeta(docSchema.ctx, {
  displayName: 'NodeSchemaCtx<doc>',
  group: 'Doc',
})
