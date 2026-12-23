import type { Editor } from '@milkdown/core'
import type { MilkdownPlugin } from '@milkdown/ctx'

import { editorViewOptionsCtx } from '@milkdown/core'
import { clipboard } from '@milkdown/plugin-clipboard'
import {
  codeBlockAttr,
  codeBlockKeymap,
  codeBlockSchema,
  commonmark,
  createCodeBlockCommand,
  createCodeBlockInputRule,
  docSchema,
  updateCodeBlockLanguageCommand,
} from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { Fragment, Slice } from '@milkdown/prose/model'
import { AllSelection, TextSelection } from '@milkdown/prose/state'
import { describe, expect, it } from 'vitest'

import { frontmatter, remarkFrontmatterPlugin } from '..'
import {
  docOf,
  drop,
  historyPlugin,
  markdownOf,
  paste,
  select,
  undoIn,
  viewOf,
  withEditor,
} from './test-utils'

const text = { 'text/plain': '---\nb: 2\n---\n\nhello\n' }
const html = {
  'text/html':
    '<pre data-type="frontmatter" data-format="yaml"><code>b: 2</code></pre><p>hello</p>',
  'text/plain': 'b: 2\n\nhello',
}

const selectAll = (editor: Editor) => {
  const view = viewOf(editor)
  view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
}

const selectAllText = (editor: Editor) => {
  const { doc } = viewOf(editor).state
  select(editor, 1, doc.content.size - 1)
}

const kept = 'doc(frontmatter("b: 2"), paragraph("hello"))'
const keptMarkdown = '---\nb: 2\n---\n\nhello\n'

// The paths of a paste. With the clipboard plugin, plain text is parsed
// as markdown. Without it, ProseMirror reads plain text as plain text, so
// only HTML can bring a frontmatter.
const paths: [string, MilkdownPlugin[], Record<string, string>][] = [
  [
    'markdown with the clipboard plugin',
    [commonmark, frontmatter, historyPlugin, clipboard].flat(),
    text,
  ],
  [
    'HTML with the clipboard plugin',
    [commonmark, frontmatter, historyPlugin, clipboard].flat(),
    html,
  ],
  [
    'HTML with the clipboard plugin used first',
    [commonmark, clipboard, frontmatter, historyPlugin].flat(),
    html,
  ],
  [
    'HTML without the clipboard plugin',
    [commonmark, frontmatter, historyPlugin].flat(),
    html,
  ],
]

describe.each(paths)('frontmatterPastePlugin, %s', (_name, plugins, data) => {
  const options = { plugins }

  it('makes a code block in the middle of the document', async () => {
    await withEditor(
      'one\n\ntwo\n',
      (editor) => {
        select(editor, 4)
        paste(editor, data)
        expect(docOf(editor)).toBe(
          'doc(paragraph("one"), code_block("b: 2"), paragraph("hello"), paragraph("two"))'
        )
        expect(markdownOf(editor)).toBe(
          'one\n\n```yaml\nb: 2\n```\n\nhello\n\ntwo\n'
        )
        expect(undoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe('doc(paragraph("one"), paragraph("two"))')
      },
      options
    )
  })

  it('makes a code block at the start of the body', async () => {
    await withEditor(
      '---\na: 1\n---\n\none\n',
      (editor) => {
        select(editor, 7)
        paste(editor, data)
        // The last pasted paragraph joins the text at the cursor.
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a: 1"), code_block("b: 2"), paragraph("helloone"))'
        )
      },
      options
    )
  })

  it.each([
    [
      'all of a document with a frontmatter',
      '---\na: 1\n---\n\none\n',
      selectAll,
    ],
    ['all of a document', 'one\n\ntwo\n', selectAll],
    ['all text of a document', 'one\n\ntwo\n', selectAllText],
    [
      'all text of a document with a list in the middle',
      'one\n\n- x\n\ntwo\n',
      selectAllText,
    ],
    ['an empty document', '', () => {}],
  ])('keeps the frontmatter over %s', async (_case, markdown, run) => {
    await withEditor(
      markdown,
      (editor) => {
        const before = docOf(editor)
        run(editor)
        paste(editor, data)
        expect(docOf(editor)).toBe(kept)
        expect(viewOf(editor).state.selection.toJSON()).toEqual({
          type: 'text',
          anchor: 12,
          head: 12,
        })
        expect(markdownOf(editor)).toBe(keptMarkdown)
        expect(undoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe(before)
      },
      options
    )
  })

  it('does nothing in a read-only editor', async () => {
    await withEditor(
      '',
      (editor) => {
        paste(editor, data)
        expect(docOf(editor)).toBe('doc(paragraph)')
      },
      {
        ...options,
        config: (ctx) =>
          ctx.update(editorViewOptionsCtx, (prev) => ({
            ...prev,
            editable: () => false,
          })),
      }
    )
  })
})

// A document that starts with a container. A text selection from the
// first text to the last text keeps the container, so a kept frontmatter
// would go into it.
const containers: [string, string][] = [
  ['a list', '- a\n- b\n\nend\n'],
  ['a blockquote', '> a\n\nend\n'],
  ['a table', '| a | b |\n| - | - |\n| c | d |\n\nend\n'],
]

describe.each(paths)(
  'frontmatterPastePlugin with a container first, %s',
  (_name, plugins, data) => {
    const options = { plugins: [...plugins, gfm].flat() }

    it.each(containers)(
      'makes a code block over all text of %s',
      async (_case, markdown) => {
        await withEditor(
          markdown,
          (editor) => {
            selectAllText(editor)
            paste(editor, data)
            const doc = docOf(editor)
            expect(doc).not.toContain('frontmatter')
            expect(doc).toContain('code_block("b: 2")')
            expect(doc).toContain('hello')
          },
          options
        )
      }
    )

    it.each(containers)(
      'keeps the frontmatter over all of %s',
      async (_case, markdown) => {
        await withEditor(
          markdown,
          (editor) => {
            selectAll(editor)
            paste(editor, data)
            expect(docOf(editor)).toBe(kept)
          },
          options
        )
      }
    )
  }
)

// A drop goes to the place of the mouse. ProseMirror reads plain text
// of a drop as plain text, also with the clipboard plugin, so only HTML
// can bring a frontmatter.
describe.each(paths.filter(([name]) => name.startsWith('HTML')))(
  'frontmatterPastePlugin on a drop, %s',
  (_name, plugins) => {
    const options = { plugins }

    it('makes a code block on a drop over all of the document', async () => {
      await withEditor(
        'one\n\ntwo\n',
        (editor) => {
          selectAll(editor)
          drop(editor, html, 5)
          expect(docOf(editor)).toBe(
            'doc(paragraph("one"), code_block("b: 2"), paragraph("hello"), paragraph("two"))'
          )
        },
        options
      )
    })

    it('makes a code block on a drop into an empty document', async () => {
      await withEditor(
        '',
        (editor) => {
          drop(editor, html, 1)
          expect(docOf(editor)).toContain('code_block("b: 2")')
          expect(docOf(editor)).not.toContain('frontmatter')
        },
        options
      )
    })
  }
)

describe('frontmatterPastePlugin', () => {
  const transform = (editor: Editor, slice: Slice) => {
    const view = viewOf(editor)
    view.someProp('transformPasted', (f) => {
      slice = f(slice, view, false)
    })
    return slice
  }

  it('makes a code block of a piece of a frontmatter', async () => {
    await withEditor('', (editor) => {
      const { schema } = viewOf(editor).state
      const piece = schema.nodes.frontmatter!.create(
        { format: 'yaml' },
        schema.text('b: 2')
      )
      // Copied from the text of a frontmatter: the slice is open.
      const slice = transform(editor, new Slice(Fragment.from(piece), 1, 1))
      expect(slice.content.toString()).toBe('<code_block("b: 2")>')
      expect(slice.content.firstChild?.attrs.language).toBe('yaml')
      expect([slice.openStart, slice.openEnd]).toEqual([1, 1])
    })
  })

  it('makes a code block of a frontmatter after the first block', async () => {
    await withEditor('', (editor) => {
      const { schema } = viewOf(editor).state
      const matter = schema.nodes.frontmatter!.create(
        { format: 'yaml' },
        schema.text('b: 2')
      )
      const slice = transform(
        editor,
        new Slice(
          Fragment.from([schema.nodes.paragraph!.create(), matter]),
          0,
          0
        )
      )
      expect(slice.content.toString()).toBe('<paragraph, code_block("b: 2")>')
    })
  })

  it('leaves a slice with no frontmatter as it is', async () => {
    await withEditor('', (editor) => {
      const { schema } = viewOf(editor).state
      const slice = new Slice(
        Fragment.from(schema.nodes.paragraph!.create(null, schema.text('a'))),
        1,
        1
      )
      expect(transform(editor, slice)).toBe(slice)
    })
  })

  it('pastes a frontmatter alone into an empty document', async () => {
    await withEditor(
      '',
      (editor) => {
        paste(editor, { 'text/plain': '---\nb: 2\n---\n' })
        expect(docOf(editor)).toBe('doc(frontmatter("b: 2"), paragraph)')
        expect(markdownOf(editor)).toBe('---\nb: 2\n---\n')
      },
      { plugins: [commonmark, frontmatter, clipboard] }
    )
  })

  it('keeps the format of a TOML frontmatter', async () => {
    const options = {
      plugins: [commonmark, frontmatter, clipboard],
      config: (ctx: Editor['ctx']) =>
        ctx.set(remarkFrontmatterPlugin.options.key, ['yaml', 'toml']),
    }
    const toml = { 'text/plain': '+++\nb = 2\n+++\n\nhello\n' }
    await withEditor(
      'one\n',
      (editor) => {
        select(editor, 4)
        paste(editor, toml)
        expect(markdownOf(editor)).toBe('one\n\n```toml\nb = 2\n```\n\nhello\n')
        selectAll(editor)
        paste(editor, toml)
        expect(markdownOf(editor)).toBe('+++\nb = 2\n+++\n\nhello\n')
      },
      options
    )
  })

  it('makes paragraphs when the schema has no code block', async () => {
    const codeBlock: MilkdownPlugin[] = [
      codeBlockAttr,
      codeBlockSchema.node,
      codeBlockSchema.ctx,
      createCodeBlockInputRule,
      createCodeBlockCommand,
      updateCodeBlockLanguageCommand,
      codeBlockKeymap.ctx,
      codeBlockKeymap.shortcuts,
    ]
    const preset = commonmark.filter((plugin) => !codeBlock.includes(plugin))
    await withEditor(
      'one\n',
      (editor) => {
        expect(viewOf(editor).state.schema.nodes.code_block).toBeUndefined()
        select(editor, 4)
        paste(editor, { 'text/plain': '---\nb: 2\nc: 3\n---\n\nhello\n' })
        // The first line joins the text at the cursor.
        expect(docOf(editor)).toBe(
          'doc(paragraph("oneb: 2"), paragraph("c: 3"), paragraph("hello"))'
        )
      },
      { plugins: [preset, frontmatter, clipboard] }
    )
  })

  it('keeps the text when the default block is a container', async () => {
    const codeBlock: MilkdownPlugin[] = [
      codeBlockAttr,
      codeBlockSchema.node,
      codeBlockSchema.ctx,
      createCodeBlockInputRule,
      createCodeBlockCommand,
      updateCodeBlockLanguageCommand,
      codeBlockKeymap.ctx,
      codeBlockKeymap.shortcuts,
    ]
    const preset = commonmark.filter((plugin) => !codeBlock.includes(plugin))
    const quotes: MilkdownPlugin = (ctx) => {
      ctx.update(docSchema.key, (prev) => (ctx) => ({
        ...prev(ctx),
        content: 'blockquote+',
      }))
      return async () => {}
    }
    await withEditor(
      '> one\n',
      (editor) => {
        const { schema } = viewOf(editor).state
        expect(schema.topNodeType.spec.content).toBe('frontmatter? blockquote+')
        select(editor, 5)
        paste(editor, html)
        // ProseMirror fits the blocks into the blockquote. The text of
        // the frontmatter stays.
        expect(docOf(editor)).toContain('paragraph("b: 2")')
        expect(docOf(editor)).toContain('paragraph("hello")')

        // A paste over a selection from the frontmatter to the end of a
        // block finds no textblock for the start of the body. It stops
        // and changes nothing.
        const view = viewOf(editor)
        const matter = schema.nodes.frontmatter!.create(
          { format: 'yaml' },
          schema.text('a: 1')
        )
        view.dispatch(view.state.tr.insert(0, matter))
        const end = TextSelection.atEnd(view.state.doc).to
        select(editor, 3, end)
        const before = docOf(editor)
        paste(editor, { 'text/plain': 'P' })
        expect(docOf(editor)).toBe(before)
      },
      { plugins: [preset, quotes, frontmatter] }
    )
  })

  it('pastes into the body when a textblock is not the default block', async () => {
    const mixed: MilkdownPlugin = (ctx) => {
      ctx.update(docSchema.key, (prev) => (ctx) => ({
        ...prev(ctx),
        content: '(blockquote | paragraph)+',
      }))
      return async () => {}
    }
    await withEditor(
      '---\na: 1\n---\n\nbody\n\nnext\n',
      (editor) => {
        const { schema } = viewOf(editor).state
        expect(schema.topNodeType.spec.content).toBe(
          'frontmatter? ((blockquote | paragraph)+)'
        )
        select(editor, 3, 11)
        paste(editor, { 'text/plain': 'P' })
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:"), paragraph("P"), paragraph("next"))'
        )
      },
      { plugins: [commonmark, mixed, frontmatter] }
    )
  })

  it('pastes into the body when the text that is left cannot keep its block', async () => {
    const mixed: MilkdownPlugin = (ctx) => {
      ctx.update(docSchema.key, (prev) => (ctx) => ({
        ...prev(ctx),
        content: '(blockquote | paragraph)+',
      }))
      return async () => {}
    }
    await withEditor(
      '---\na: 1\n---\n\n> ```\n> code\n> ```\n',
      (editor) => {
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a: 1"), blockquote(code_block("code")))'
        )
        // From after `a:` to after `co`.
        select(editor, 3, 10)
        paste(editor, { 'text/plain': 'P' })
        // A code block cannot be a child of the doc node here, so the
        // text that is left goes into a paragraph. The blockquote
        // stays, with an empty paragraph.
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a:"), paragraph("Pde"), blockquote(paragraph))'
        )
      },
      { plugins: [commonmark, mixed, frontmatter] }
    )
  })

  it('keeps the selection in the middle as a plain paste', async () => {
    await withEditor(
      'one\n\ntwo\n',
      (editor) => {
        const view = viewOf(editor)
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(view.state.doc, 2, 7))
        )
        paste(editor, text)
        expect(docOf(editor)).not.toContain('frontmatter')
      },
      { plugins: [commonmark, frontmatter, clipboard] }
    )
  })
})
