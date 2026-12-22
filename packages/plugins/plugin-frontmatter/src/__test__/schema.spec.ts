import type { Editor } from '@milkdown/core'
import type { MilkdownPlugin } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { NodeSchema } from '@milkdown/transformer'

import { parserCtx, schemaCtx } from '@milkdown/core'
import { trailing } from '@milkdown/plugin-trailing'
import { commonmark, docSchema } from '@milkdown/preset-commonmark'
import { TextSelection } from '@milkdown/prose/state'
import { describe, expect, it } from 'vitest'

import {
  frontmatter,
  frontmatterDoc,
  frontmatterSchema,
  remarkFrontmatterPlugin,
} from '..'
import { docOf, markdownOf, viewOf, withEditor } from './test-utils'

// Change the doc node in the setup phase, as `frontmatterDoc` does.
function updateDoc(change: (prev: NodeSchema) => Partial<NodeSchema>) {
  const plugin: MilkdownPlugin = (ctx) => {
    ctx.update(docSchema.key, (prev) => (ctx) => {
      const spec = prev(ctx)
      return { ...spec, ...change(spec) }
    })
    return async () => {}
  }
  return plugin
}

const contentOf = (editor: Editor) =>
  editor.ctx.get(schemaCtx).topNodeType.spec.content

const pressEnter = (editor: Editor) => {
  const view = viewOf(editor)
  const event = new KeyboardEvent('keydown', { key: 'Enter' })
  return view.someProp('handleKeyDown', (f) => f(view, event))
}

describe('frontmatter schema', () => {
  it('lets the doc node start with a frontmatter', async () => {
    expect(await withEditor('', contentOf)).toBe('frontmatter? block+')
  })

  it('fills an empty document with a paragraph', async () => {
    const result = await withEditor('', (editor) => {
      const schema = editor.ctx.get(schemaCtx)
      const { doc } = schema.nodes
      return {
        names: Object.keys(schema.nodes),
        defaultType: doc!.contentMatch.defaultType?.name,
        filled: doc!.createAndFill()?.toString(),
        parsed: editor.ctx.get(parserCtx)('').toString(),
        view: docOf(editor),
      }
    })
    // The frontmatter is the last node of the schema. The doc node and
    // the paragraph come first.
    expect(result.names.at(0)).toBe('doc')
    expect(result.names.at(-1)).toBe('frontmatter')
    expect(result.defaultType).toBe('paragraph')
    expect(result.filled).toBe('doc(paragraph)')
    expect(result.parsed).toBe('doc(paragraph)')
    expect(result.view).toBe('doc(paragraph)')
  })

  it('allows the frontmatter only as the first child of the doc node', async () => {
    await withEditor('', (editor) => {
      const schema = editor.ctx.get(schemaCtx)
      const { doc, paragraph, blockquote, frontmatter } = schema.nodes
      const matter = () => frontmatter!.create(null, schema.text('a: 1'))
      const para = () => paragraph!.create(null, schema.text('b'))
      const check = (node: Node) => () => node.check()

      expect(check(doc!.create(null, [matter(), para()]))).not.toThrow()
      expect(check(doc!.create(null, [para(), matter()]))).toThrow()
      expect(check(doc!.create(null, [matter(), matter(), para()]))).toThrow()
      expect(check(doc!.create(null, [matter()]))).toThrow()
      expect(
        check(doc!.create(null, [blockquote!.create(null, [matter()])]))
      ).toThrow()
    })
  })

  it('takes no marks and no nodes but text', async () => {
    await withEditor('', (editor) => {
      const schema = editor.ctx.get(schemaCtx)
      const { frontmatter, hardbreak } = schema.nodes
      const strong = schema.marks.strong!.create()
      expect(() =>
        frontmatter!.create(null, schema.text('a', [strong])).check()
      ).toThrow()
      expect(() =>
        frontmatter!.create(null, hardbreak!.create()).check()
      ).toThrow()
      expect(frontmatter!.spec).toMatchObject({
        code: true,
        defining: true,
        isolating: true,
        marks: '',
      })
    })
  })

  it('does not get a frontmatter from the trailing plugin', async () => {
    // The plugin appends its node after the next transaction.
    const afterTransaction = (editor: Editor) => {
      const view = viewOf(editor)
      view.dispatch(view.state.tr)
      return docOf(editor)
    }
    const plugins = [commonmark, frontmatter, trailing]
    expect(await withEditor('', afterTransaction, { plugins })).toBe(
      'doc(paragraph)'
    )
    expect(
      await withEditor('---\na: 1\n---\n\n```\ncode\n```\n', afterTransaction, {
        plugins,
      })
    ).toBe('doc(frontmatter("a: 1"), code_block("code"), paragraph)')
    expect(
      await withEditor('---\na: 1\n---\n', afterTransaction, { plugins })
    ).toBe('doc(frontmatter("a: 1"), paragraph)')
  })

  it('does not split a paragraph into a frontmatter', async () => {
    for (const at of ['start', 'middle', 'end'] as const) {
      const doc = await withEditor('ab\n', (editor) => {
        const view = viewOf(editor)
        const pos = at === 'start' ? 1 : at === 'middle' ? 2 : 3
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
        )
        expect(pressEnter(editor)).toBe(true)
        return docOf(editor)
      })
      expect(doc).not.toContain('frontmatter')
    }
  })

  it('adds a line in the frontmatter on Enter', async () => {
    const result = await withEditor('---\na: 1\n---\n\nbody\n', (editor) => {
      const view = viewOf(editor)
      const end = 1 + view.state.doc.firstChild!.content.size
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, end))
      )
      pressEnter(editor)
      view.dispatch(view.state.tr.insertText('b: 2'))
      return { doc: docOf(editor), markdown: markdownOf(editor) }
    })
    expect(result).toEqual({
      doc: 'doc(frontmatter("a: 1\\nb: 2"), paragraph("body"))',
      markdown: '---\na: 1\nb: 2\n---\n\nbody\n',
    })
  })
})

describe('frontmatter doc extension', () => {
  it('keeps the content that another plugin set before it', async () => {
    const plugins = [
      commonmark,
      updateDoc(() => ({ content: 'heading block*' })),
      frontmatter,
    ]
    expect(await withEditor('# a\n', contentOf, { plugins })).toBe(
      'frontmatter? heading block*'
    )
  })

  it('keeps the other fields of the doc node', async () => {
    const plugins = [
      commonmark,
      updateDoc(() => ({ attrs: { source: { default: 'x' } } })),
      frontmatter,
    ]
    const spec = await withEditor(
      '',
      (editor) => editor.ctx.get(schemaCtx).topNodeType.spec,
      { plugins }
    )
    expect(spec.content).toBe('frontmatter? block+')
    expect(spec.attrs).toEqual({ source: { default: 'x' } })
  })

  it('puts alternatives in parentheses', async () => {
    const plugins = [
      commonmark,
      updateDoc(() => ({ content: 'heading+ | paragraph+' })),
      frontmatter,
    ]
    expect(await withEditor('a\n', contentOf, { plugins })).toBe(
      'frontmatter? (heading+ | paragraph+)'
    )
  })

  it('does not add the frontmatter twice', async () => {
    const plugins = [
      commonmark,
      updateDoc(() => ({ content: 'frontmatter? block+' })),
      frontmatter,
    ]
    expect(await withEditor('', contentOf, { plugins })).toBe(
      'frontmatter? block+'
    )
  })

  it('keeps a change of a plugin after it', async () => {
    const plugins = [
      commonmark,
      frontmatter,
      updateDoc((prev) => ({ content: `${prev.content} heading?` })),
    ]
    expect(await withEditor('', contentOf, { plugins })).toBe(
      'frontmatter? block+ heading?'
    )
  })

  // A removal changes the slice of the doc node at once. The next
  // creation builds the schema from that list of plugins.
  const removeAndCreate = async (
    editor: Editor,
    plugins: MilkdownPlugin | MilkdownPlugin[]
  ) => {
    await editor.remove(plugins)
    const now = editor.ctx.get(docSchema.key)(editor.ctx).content
    await editor.create()
    return { now, created: contentOf(editor), doc: docOf(editor) }
  }

  it('takes back its change when it is removed', async () => {
    const result = await withEditor('---\na: 1\n---\n', (editor) =>
      removeAndCreate(editor, frontmatter)
    )
    expect(result).toEqual({
      now: 'block+',
      created: 'block+',
      doc: 'doc(hr, heading("a: 1"))',
    })
  })

  it('keeps the change of a plugin after it when it is removed', async () => {
    const after = updateDoc((prev) => ({
      content: `${prev.content} heading?`,
      attrs: { source: { default: 'x' } },
    }))
    const plugins = [commonmark, frontmatter, after]
    const result = await withEditor(
      '---\na: 1\n---\n',
      async (editor) => {
        const created = await removeAndCreate(editor, frontmatter)
        return {
          ...created,
          attrs: editor.ctx.get(schemaCtx).topNodeType.spec.attrs,
        }
      },
      { plugins }
    )
    expect(result).toEqual({
      now: 'block+ heading?',
      created: 'block+ heading?',
      doc: 'doc(hr, heading("a: 1"))',
      attrs: { source: { default: 'x' } },
    })
  })

  it.each([
    ['frontmatter block+'],
    ['frontmatter* block+'],
    ['block+ frontmatter?'],
    ['frontmatter? block+'],
  ])('leaves `%s` as it is', async (content) => {
    const plugins = [commonmark, updateDoc(() => ({ content })), frontmatter]
    expect(await withEditor('', contentOf, { plugins })).toBe(content)
  })

  it('fails when it comes before the commonmark preset', async () => {
    await expect(
      withEditor('', () => {}, { plugins: [frontmatter, commonmark] })
    ).rejects.toThrow('Context "doc" not found')
  })

  // `frontmatterSchema` is exported alone. The order of the nodes in
  // the schema does not change the default type of the doc node: the
  // content expression puts the frontmatter last.
  it('fills an empty document with a paragraph when the schema comes first', async () => {
    const plugins = [
      remarkFrontmatterPlugin,
      frontmatterSchema,
      commonmark,
      frontmatterDoc,
    ]
    const result = await withEditor(
      '',
      (editor) => {
        const schema = editor.ctx.get(schemaCtx)
        const match = schema.nodes.doc!.contentMatch
        return {
          first: Object.keys(schema.nodes)[0],
          next: match.edge(match.edgeCount - 1).type.name,
          defaultType: match.defaultType?.name,
          doc: docOf(editor),
        }
      },
      { plugins }
    )
    expect(result).toEqual({
      first: 'frontmatter',
      next: 'frontmatter',
      defaultType: 'paragraph',
      doc: 'doc(paragraph)',
    })
  })

  it('cannot load a frontmatter with the schema but no frontmatterDoc', async () => {
    const plugins = [commonmark, remarkFrontmatterPlugin, frontmatterSchema]
    await expect(
      withEditor('---\na: 1\n---\n\nb\n', () => {}, { plugins })
    ).rejects.toThrow('Cannot create node for doc')
  })
})
