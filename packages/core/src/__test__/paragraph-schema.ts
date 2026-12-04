import type { NodeSchema } from '@milkdown/transformer'

import type { Config } from '../internal-plugin'

import { defaultValueCtx, nodesCtx } from '../internal-plugin'

// A document of plain paragraphs, enough to parse and serialize markdown
// without a preset.
const nodes: Array<[string, NodeSchema]> = [
  [
    'doc',
    {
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
          state.injectRoot('root', node.content)
        },
      },
    },
  ],
  [
    'paragraph',
    {
      content: 'inline*',
      group: 'block',
      parseDOM: [{ tag: 'p' }],
      toDOM: () => ['p', 0],
      parseMarkdown: {
        match: ({ type }) => type === 'paragraph',
        runner: (state, node, type) => {
          state.openNode(type)
          state.next(node.children)
          state.closeNode()
        },
      },
      toMarkdown: {
        match: (node) => node.type.name === 'paragraph',
        runner: (state, node) => {
          state.openNode('paragraph')
          node.content.forEach((child) => {
            state.addNode('text', undefined, child.text)
          })
          state.closeNode()
        },
      },
    },
  ],
  [
    'text',
    {
      group: 'inline',
      parseMarkdown: {
        match: ({ type }) => type === 'text',
        runner: (state, node) => {
          state.addText(node.value as string)
        },
      },
      toMarkdown: {
        match: (node) => node.type.name === 'text',
        runner: (state, node) => {
          state.addNode('text', undefined, node.text as string)
        },
      },
    },
  ],
]

/// Load the test schema and a default value.
export const withParagraphs =
  (markdown: string): Config =>
  (ctx) => {
    ctx.set(defaultValueCtx, markdown)
    ctx.update(nodesCtx, (xs) => [...xs, ...nodes])
  }
