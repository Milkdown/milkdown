import { $nodeSchema } from '@milkdown/utils'

import { withMeta } from '../__internal__/with-meta'
import { invalidMessageOf } from '../config'
import { MDX_INVALID } from '../recover'

// A rule for an element of MDX has to be asked before the rule of the
// commonmark preset for the same tag, which takes every `pre` at the
// default priority of 50 and every `code` at 100.
const PRE_PRIORITY = 60
const CODE_PRIORITY = 110

/// Schema for the `import` and `export` statements of an MDX document.
/// The node holds the source as text. The editor does not run it.
export const mdxEsmSchema = $nodeSchema('mdx_esm', () => ({
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  parseDOM: [
    {
      tag: 'pre[data-type="mdx-esm"]',
      priority: PRE_PRIORITY,
      preserveWhitespace: 'full',
    },
  ],
  toDOM: () => ['pre', { 'data-type': 'mdx-esm' }, ['code', 0]],
  parseMarkdown: {
    match: (node) => node.type === 'mdxjsEsm',
    runner: (state, node, type) => {
      state.openNode(type)
      if (node.value) state.addText(node.value as string)
      state.closeNode()
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'mdx_esm',
    runner: (state, node) => {
      // Statements with no text have no markdown form.
      if (node.textContent)
        state.addNode('mdxjsEsm', undefined, node.textContent)
    },
  },
}))

withMeta(mdxEsmSchema.node, {
  displayName: 'NodeSchema<mdxEsm>',
  group: 'Mdx',
})
withMeta(mdxEsmSchema.ctx, {
  displayName: 'NodeSchemaCtx<mdxEsm>',
  group: 'Mdx',
})

/// Schema for an expression in braces that is on its own between blocks,
/// such as `{props.children}`. The node holds the source as text.
export const mdxFlowExpressionSchema = $nodeSchema(
  'mdx_flow_expression',
  () => ({
    group: 'block',
    content: 'text*',
    marks: '',
    code: true,
    defining: true,
    parseDOM: [
      {
        tag: 'pre[data-type="mdx-flow-expression"]',
        priority: PRE_PRIORITY,
        preserveWhitespace: 'full',
      },
    ],
    toDOM: () => ['pre', { 'data-type': 'mdx-flow-expression' }, ['code', 0]],
    parseMarkdown: {
      match: (node) => node.type === 'mdxFlowExpression',
      runner: (state, node, type) => {
        state.openNode(type)
        if (node.value) state.addText(node.value as string)
        state.closeNode()
      },
    },
    toMarkdown: {
      match: (node) => node.type.name === 'mdx_flow_expression',
      runner: (state, node) => {
        state.addNode('mdxFlowExpression', undefined, node.textContent)
      },
    },
  })
)

withMeta(mdxFlowExpressionSchema.node, {
  displayName: 'NodeSchema<mdxFlowExpression>',
  group: 'Mdx',
})
withMeta(mdxFlowExpressionSchema.ctx, {
  displayName: 'NodeSchemaCtx<mdxFlowExpression>',
  group: 'Mdx',
})

/// Schema for an expression in braces in a line of text, such as
/// `{1 + 1}`. The node holds the source in its `value` attribute.
export const mdxTextExpressionSchema = $nodeSchema(
  'mdx_text_expression',
  () => ({
    group: 'inline',
    inline: true,
    atom: true,
    attrs: {
      value: { default: '', validate: 'string' },
    },
    parseDOM: [
      {
        tag: 'code[data-type="mdx-text-expression"]',
        priority: CODE_PRIORITY,
        getAttrs: (dom) => ({ value: dom.dataset.value ?? '' }),
      },
    ],
    toDOM: (node) => [
      'code',
      { 'data-type': 'mdx-text-expression', 'data-value': node.attrs.value },
      `{${node.attrs.value}}`,
    ],
    parseMarkdown: {
      match: (node) => node.type === 'mdxTextExpression',
      runner: (state, node, type) => {
        state.addNode(type, { value: (node.value as string | undefined) ?? '' })
      },
    },
    toMarkdown: {
      match: (node) => node.type.name === 'mdx_text_expression',
      runner: (state, node) => {
        state.addNode('mdxTextExpression', undefined, node.attrs.value)
      },
    },
  })
)

withMeta(mdxTextExpressionSchema.node, {
  displayName: 'NodeSchema<mdxTextExpression>',
  group: 'Mdx',
})
withMeta(mdxTextExpressionSchema.ctx, {
  displayName: 'NodeSchemaCtx<mdxTextExpression>',
  group: 'Mdx',
})

/// Schema for a piece of the document that is not valid MDX. The node
/// holds the text as it is in the markdown, and the serializer writes it
/// back unchanged. `message` is what the parser said about it, as
/// `formatMessage` of `mdxInvalidConfig` gives it.
///
/// The text can be edited. `mdxInvalidUpgradePlugin` replaces the node
/// once the text is valid.
export const mdxInvalidSchema = $nodeSchema('mdx_invalid', (ctx) => ({
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  attrs: {
    message: { default: '', validate: 'string' },
  },
  parseDOM: [
    {
      tag: 'pre[data-type="mdx-invalid"]',
      priority: PRE_PRIORITY,
      preserveWhitespace: 'full',
      getAttrs: (dom) => ({ message: dom.dataset.message ?? '' }),
    },
  ],
  toDOM: (node) => [
    'pre',
    { 'data-type': 'mdx-invalid', 'data-message': node.attrs.message },
    ['code', 0],
  ],
  parseMarkdown: {
    match: (node) => node.type === MDX_INVALID,
    runner: (state, node, type) => {
      const { message: reason, ruleId, source } = node
      const message =
        typeof reason === 'string'
          ? invalidMessageOf(ctx, {
              reason,
              ...(typeof ruleId === 'string' ? { ruleId } : null),
              ...(typeof source === 'string' ? { source } : null),
            })
          : ''
      state.openNode(type, { message })
      if (node.value) state.addText(node.value as string)
      state.closeNode()
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'mdx_invalid',
    runner: (state, node) => {
      if (node.textContent)
        state.addNode(MDX_INVALID, undefined, node.textContent)
    },
  },
}))

withMeta(mdxInvalidSchema.node, {
  displayName: 'NodeSchema<mdxInvalid>',
  group: 'Mdx',
})
withMeta(mdxInvalidSchema.ctx, {
  displayName: 'NodeSchemaCtx<mdxInvalid>',
  group: 'Mdx',
})
