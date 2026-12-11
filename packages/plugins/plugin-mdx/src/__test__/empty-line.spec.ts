import { defaultValueCtx, Editor } from '@milkdown/core'
import {
  blockContainerTypes,
  commonmark,
  remarkPreserveEmptyLinePlugin,
} from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { describe, expect, it } from 'vitest'

import { mdx, mdxBlockContainer } from '..'
import { docOf, markdownOf, roundTrip, viewOf, withEditor } from './test-utils'

describe('mdx empty line', () => {
  it.each([
    [
      'between blocks',
      'a\n\n<br />\n\nb\n',
      'paragraph("a"), paragraph, paragraph("b")',
    ],
    [
      'in a list item',
      '* a\n\n  <br />\n\n  b\n',
      'bullet_list(list_item(paragraph("a"), paragraph, paragraph("b")))',
    ],
    ['in a blockquote', '> <br />\n', 'blockquote(paragraph)'],
    [
      'in a component',
      '<Callout>\n  a\n\n  <br />\n\n  b\n</Callout>\n',
      'mdx_jsx_flow(paragraph("a"), paragraph, paragraph("b"))',
    ],
  ])('keeps an empty paragraph %s', async (_name, markdown, expected) => {
    expect(await docOf(markdown)).toBe(`doc(${expected})`)
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('reads a placeholder in a table cell as an empty cell', async () => {
    const markdown = '| a | b |\n| - | - |\n| <br /> | 2 |\n'

    expect(await docOf(markdown, { plugins: [gfm] })).toContain(
      'table_row(table_cell(paragraph), table_cell(paragraph("2")))'
    )
  })

  it('keeps a `br` that is not a placeholder', async () => {
    expect(await docOf('a <br /> b\n')).toBe(
      'doc(paragraph("a ", mdx_jsx_text, " b"))'
    )
    expect(await docOf('<br clear="all" />\n')).toBe('doc(mdx_jsx_flow)')
  })

  it('registers the flow element as a block container', async () => {
    await withEditor('', (editor) => {
      expect(editor.ctx.get(blockContainerTypes.key)).toContain(
        'mdxJsxFlowElement'
      )
    })
  })

  it('leaves a `br` an element with no empty line plugin', async () => {
    const markdown = 'a\n\n<br />\n\nb\n'
    const editor = Editor.make().config((ctx) => {
      ctx.set(defaultValueCtx, markdown)
    })
    editor
      .use(
        commonmark.filter(
          (plugin) => !remarkPreserveEmptyLinePlugin.includes(plugin)
        )
      )
      .use(mdx)
    await editor.create()
    try {
      expect(viewOf(editor).state.doc.toString()).toBe(
        'doc(paragraph("a"), mdx_jsx_flow, paragraph("b"))'
      )
      expect(markdownOf(editor)).toBe(markdown)
    } finally {
      await editor.destroy()
    }
  })

  it('leaves a container that it did not add when it is removed', async () => {
    const own = 'mdxJsxFlowElement'
    await withEditor(
      '',
      async (editor) => {
        await editor.remove(mdxBlockContainer)
        expect(editor.ctx.get(blockContainerTypes.key)).toContain(own)
      },
      {
        config: (ctx) =>
          ctx.update(blockContainerTypes.key, (types) => [...types, own]),
      }
    )
  })

  it('takes the container that it added away when it is removed', async () => {
    await withEditor('', async (editor) => {
      await editor.remove(mdxBlockContainer)
      expect(editor.ctx.get(blockContainerTypes.key)).not.toContain(
        'mdxJsxFlowElement'
      )
    })
  })
})
