import type { Node, Schema } from '@milkdown/prose/model'

import { schemaCtx, serializerCtx } from '@milkdown/core'
import { $node, $remark } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { commonmark } from '..'
import { withEditor } from './test-utils'

// https://github.com/Milkdown/milkdown/issues/2769
// An unsafe pattern can have `beforeNode` or `afterNode`, for example the
// `:` before a text directive. The text handler must give the siblings to
// `safe`, as the default handler does.
describe('unsafe patterns that need a sibling node (#2769)', () => {
  // A small directive-like syntax: a `cite` node writes `:cite`.
  const citeSyntax = $remark(
    'citeSyntax',
    () =>
      function () {
        const data = this.data() as { toMarkdownExtensions?: unknown[] }
        data.toMarkdownExtensions ??= []
        data.toMarkdownExtensions.push({
          unsafe: [
            { character: ':', afterNode: 'cite', inConstruct: 'phrasing' },
            { character: '!', beforeNode: 'cite', inConstruct: 'phrasing' },
          ],
          handlers: { cite: () => ':cite' },
        })
      }
  )
  const cite = $node('cite', () => ({
    group: 'inline',
    inline: true,
    atom: true,
    parseDOM: [{ tag: 'span[data-cite]' }],
    toDOM: () => ['span', { 'data-cite': '' }],
    parseMarkdown: {
      match: (node) => node.type === 'cite',
      runner: (state, _, type) => {
        state.addNode(type)
      },
    },
    toMarkdown: {
      match: (node) => node.type.name === 'cite',
      runner: (state) => {
        state.addNode('cite')
      },
    },
  }))

  function serialize(build: (schema: Schema) => Node[]) {
    return withEditor(
      '',
      (editor) => {
        const schema = editor.ctx.get(schemaCtx)
        const doc = schema.node('doc', null, [
          schema.node('paragraph', null, build(schema)),
        ])
        return editor.ctx.get(serializerCtx)(doc)
      },
      commonmark,
      citeSyntax,
      cite
    )
  }

  it.each([
    [['Note:', 'cite'], 'Note\\::cite'],
    [['Note:', 'cite', ' end'], 'Note\\::cite end'],
    // The trailing space is written out of `safe`, so the `:` does not
    // touch the next node.
    [['Note: ', 'cite', ' end'], 'Note: :cite end'],
    [['Note:\t', 'cite'], 'Note:\t:cite'],
    [['cite', '! x'], ':cite\\! x'],
    [['cite', ' ! x'], ':cite ! x'],
    [['cite', ': after ', 'cite'], ':cite: after :cite'],
    [['a!', 'cite', ':b'], 'a!:cite:b'],
  ])('writes %j as %j', async (parts, markdown) => {
    const output = await serialize((schema) =>
      parts.map((part) =>
        part === 'cite' ? schema.nodes.cite!.create() : schema.text(part)
      )
    )
    expect(output).toBe(`${markdown}\n`)
  })
})
