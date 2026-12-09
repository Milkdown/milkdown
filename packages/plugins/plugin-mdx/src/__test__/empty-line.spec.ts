import { blockContainerTypes } from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { describe, expect, it } from 'vitest'

import { docOf, roundTrip, withEditor } from './test-utils'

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
})
