import { $nodeSchema } from '@milkdown/utils'

import { withMeta } from '../__internal__/with-meta'
import { cleanAttributes, parseAttributes } from '../attributes'

// Called by each schema, so no editor shares the default array.
const attrs = () => ({
  /// The name of the tag. `null` for a fragment `<>`.
  name: { default: null },
  /// The attributes, as `MdxJsxAttributeNode[]`.
  attributes: { default: [] },
})

const domAttrsOf = (
  type: string,
  node: { attrs: Record<string, unknown> }
) => ({
  'data-type': type,
  'data-name': (node.attrs.name as string | null) ?? '',
  'data-attributes': JSON.stringify(node.attrs.attributes),
})

const attrsOfDom = (dom: HTMLElement) => ({
  name: dom.dataset.name || null,
  attributes: parseAttributes(dom.dataset.attributes),
})

/// Schema for a JSX element that is on its own between blocks, such as
/// `<Callout>` with blocks in it. The blocks stay markdown that can be
/// edited. An element with no content is written as `<Callout />`.
export const mdxJsxFlowSchema = $nodeSchema('mdx_jsx_flow', () => ({
  group: 'block',
  content: 'block*',
  defining: true,
  attrs: attrs(),
  parseDOM: [{ tag: 'div[data-type="mdx-jsx-flow"]', getAttrs: attrsOfDom }],
  toDOM: (node) => ['div', domAttrsOf('mdx-jsx-flow', node), 0],
  parseMarkdown: {
    match: (node) => node.type === 'mdxJsxFlowElement',
    runner: (state, node, type) => {
      state.openNode(type, {
        name: (node.name as string | null | undefined) ?? null,
        attributes: cleanAttributes(node.attributes),
      })
      state.next(node.children)
      state.closeNode()
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'mdx_jsx_flow',
    runner: (state, node) => {
      state.openNode('mdxJsxFlowElement', undefined, {
        name: node.attrs.name,
        attributes: node.attrs.attributes,
      })
      state.next(node.content)
      state.closeNode()
    },
  },
}))

withMeta(mdxJsxFlowSchema.node, {
  displayName: 'NodeSchema<mdxJsxFlow>',
  group: 'Mdx',
})
withMeta(mdxJsxFlowSchema.ctx, {
  displayName: 'NodeSchemaCtx<mdxJsxFlow>',
  group: 'Mdx',
})

/// Schema for a JSX element in a line of text, such as `<Kbd>Ctrl</Kbd>`.
/// It is a node and not a mark, so two elements next to each other stay
/// two, and an element can be in an element of the same name.
export const mdxJsxTextSchema = $nodeSchema('mdx_jsx_text', () => ({
  group: 'inline',
  inline: true,
  content: 'inline*',
  attrs: attrs(),
  parseDOM: [
    {
      tag: 'span[data-type="mdx-jsx-text"]',
      getAttrs: attrsOfDom,
      // The parser drops a space at the start and at the end of a node
      // otherwise, and `<Kbd> a </Kbd>` has both.
      preserveWhitespace: true,
    },
  ],
  toDOM: (node) => ['span', domAttrsOf('mdx-jsx-text', node), 0],
  parseMarkdown: {
    match: (node) => node.type === 'mdxJsxTextElement',
    runner: (state, node, type) => {
      state.openNode(type, {
        name: (node.name as string | null | undefined) ?? null,
        attributes: cleanAttributes(node.attributes),
      })
      state.next(node.children)
      state.closeNode()
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'mdx_jsx_text',
    runner: (state, node) => {
      state.openNode('mdxJsxTextElement', undefined, {
        name: node.attrs.name,
        attributes: node.attrs.attributes,
      })
      state.next(node.content)
      state.closeNode()
    },
  },
}))

withMeta(mdxJsxTextSchema.node, {
  displayName: 'NodeSchema<mdxJsxText>',
  group: 'Mdx',
})
withMeta(mdxJsxTextSchema.ctx, {
  displayName: 'NodeSchemaCtx<mdxJsxText>',
  group: 'Mdx',
})
