import type { MilkdownPlugin } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { NodeSchema } from '@milkdown/transformer'

import {
  defaultValueCtx,
  Editor,
  nodesCtx,
  parserCtx,
  schemaCtx,
} from '@milkdown/core'
import { $node, getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { commonmark, docSchema } from '..'
import { withEditor } from './test-utils'

// A node with no group, like a frontmatter node. Only the doc content
// expression can put it in a document.
const probe = $node('probe', () => ({
  content: 'text*',
  parseDOM: [{ tag: 'div[data-type="probe"]' }],
  toDOM: () => ['div', { 'data-type': 'probe' }, 0],
  parseMarkdown: {
    match: () => false,
    runner: () => {},
  },
  toMarkdown: {
    match: () => false,
    runner: () => {},
  },
}))

// Change the doc node in the setup phase. The plugin must come after the
// preset, because the preset injects the slice.
function updateDoc(
  change: (prev: NodeSchema) => Partial<NodeSchema>
): MilkdownPlugin {
  return (ctx) => {
    ctx.update(docSchema.key, (prev) => (ctx) => {
      const spec = prev(ctx)
      return { ...spec, ...change(spec) }
    })
    return async () => {}
  }
}

const withProbe = updateDoc(() => ({ content: 'probe? block+' }))
const withAttrs = updateDoc(() => ({
  attrs: { source: { default: 'extended' } },
}))

describe('update docSchema from a plugin', () => {
  it('keeps the default doc content when no plugin changes it', async () => {
    await withEditor(
      '',
      (editor) => {
        const { topNodeType } = editor.ctx.get(schemaCtx)
        expect(topNodeType.spec.content).toBe('block+')
      },
      commonmark
    )
  })

  it('replaces the doc node in place', async () => {
    await withEditor(
      '',
      (editor) => {
        const nodes = editor.ctx.get(nodesCtx)
        const docs = nodes.filter(([id]) => id === 'doc')
        expect(docs).toHaveLength(1)
        expect(nodes[0]?.[0]).toBe('doc')
        expect(nodes[0]?.[1].content).toBe('probe? block+')
        expect(editor.ctx.get(schemaCtx).topNodeType.name).toBe('doc')
      },
      commonmark,
      probe,
      withProbe
    )
  })

  it('creates doc(paragraph) for an empty document', async () => {
    await withEditor(
      '',
      (editor) => {
        const schema = editor.ctx.get(schemaCtx)
        expect(schema.topNodeType.spec.content).toBe('probe? block+')
        expect(schema.topNodeType.createAndFill()?.toJSON()).toEqual({
          type: 'doc',
          content: [{ type: 'paragraph' }],
        })
        expect(editor.ctx.get(parserCtx)('').toJSON()).toEqual({
          type: 'doc',
          content: [{ type: 'paragraph' }],
        })
      },
      commonmark,
      probe,
      withProbe
    )
  })

  it('allows the node with no group only as the first child', async () => {
    await withEditor(
      '',
      (editor) => {
        const schema = editor.ctx.get(schemaCtx)
        const { doc, paragraph, blockquote } = schema.nodes
        const node = () => schema.nodes.probe!.create(null, schema.text('a'))
        const para = () => paragraph!.create(null, schema.text('b'))
        const check = (d: Node) => () => d.check()

        expect(check(doc!.create(null, [node(), para()]))).not.toThrow()
        expect(check(doc!.create(null, [para(), node()]))).toThrow()
        expect(
          check(doc!.create(null, [blockquote!.create(null, [node()])]))
        ).toThrow()
      },
      commonmark,
      probe,
      withProbe
    )
  })

  it('keeps the changes of two plugins', async () => {
    await withEditor(
      '',
      (editor) => {
        const { topNodeType } = editor.ctx.get(schemaCtx)
        expect(topNodeType.spec.content).toBe('probe? block+')
        expect(topNodeType.spec.attrs).toEqual({
          source: { default: 'extended' },
        })
      },
      commonmark,
      probe,
      withProbe,
      withAttrs
    )
  })

  it('keeps the markdown round trip', async () => {
    const markdown = '# Title\n\nSome *text*.\n\n- a\n- b\n'
    await withEditor(
      markdown,
      (editor) => {
        const { topNodeType } = editor.ctx.get(schemaCtx)
        expect(topNodeType.spec.content).toBe('probe? block+')
        expect(editor.action(getMarkdown())).toBe(markdown)
      },
      commonmark,
      probe,
      withProbe
    )
  })

  it('fails when the plugin comes before the preset', async () => {
    const editor = Editor.make()
      .config((ctx) => ctx.set(defaultValueCtx, ''))
      .use(withProbe)
      .use(commonmark)
      .use(probe)
    // The create does the cleanup before it rejects, so there is no
    // editor to destroy.
    await expect(editor.create()).rejects.toThrow('Context "doc" not found')
  })
})
