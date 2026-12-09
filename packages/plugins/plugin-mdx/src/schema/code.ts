import { $nodeSchema } from '@milkdown/utils'

import { withMeta } from '../__internal__/with-meta'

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
