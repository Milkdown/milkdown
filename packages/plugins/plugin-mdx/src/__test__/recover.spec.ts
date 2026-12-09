import type { Editor } from '@milkdown/core'

import { parserCtx, remarkCtx } from '@milkdown/core'
import { describe, expect, it } from 'vitest'

import { remarkMdxRecoverPlugin } from '..'
import { parseWithRecovery } from '../recover'
import { docOf, roundTrip, viewOf, withEditor } from './test-utils'

interface TreeNode {
  type: string
  value?: string
  position?: { start: { offset: number }; end: { offset: number } }
  children?: TreeNode[]
}

const treeOf = (markdown: string) =>
  withEditor('', (editor) => {
    const remark = editor.ctx.get(remarkCtx)
    return remark.runSync(remark.parse(markdown), markdown) as TreeNode
  })

describe('mdx recovery', () => {
  it.each([
    [
      'a tag that is not closed',
      'a\n\n<Foo>\n\nb\n',
      'paragraph("a"), mdx_invalid("<Foo>"), paragraph("b")',
    ],
    [
      'a closing tag of another name',
      'a\n\n<Foo>\n\nb\n\n</Bar>\n',
      'paragraph("a"), mdx_invalid("<Foo>"), paragraph("b"), mdx_invalid("</Bar>")',
    ],
    [
      'a closing tag with no opening tag',
      'a\n\n</Foo>\n',
      'paragraph("a"), mdx_invalid("</Foo>")',
    ],
    [
      'a brace that is not closed',
      'a\n\nb {1 +\n\nc\n',
      'paragraph("a"), mdx_invalid("b {1 +"), paragraph("c")',
    ],
    [
      'an expression that is not JavaScript',
      'a\n\nb {1 +}\n\nc\n',
      'paragraph("a"), mdx_invalid("b {1 +}"), paragraph("c")',
    ],
    [
      'an attribute with no value after `=`',
      '<Foo a=>\n\nc\n',
      'mdx_invalid("<Foo a=>"), paragraph("c")',
    ],
    [
      'an html tag that is not closed',
      'a <br> b\n\nc\n',
      'mdx_invalid("a <br> b"), paragraph("c")',
    ],
    [
      'an autolink',
      '<https://example.com>\n\nc\n',
      'mdx_invalid("<https://example.com>"), paragraph("c")',
    ],
    [
      'an import that is not JavaScript',
      'import {a from "b"\n\nc\n',
      'mdx_invalid("import {a from \\"b\\""), paragraph("c")',
    ],
    [
      'an error in a component',
      '<Foo>\n\na {\n\nb\n\n</Foo>\n',
      'mdx_invalid("<Foo>"), mdx_invalid("a {"), paragraph("b"), mdx_invalid("</Foo>")',
    ],
    [
      'an error in a nested component',
      '<A>\n\n<B>\n\n</C>\n\n</B>\n\n</A>\n',
      'mdx_invalid("<A>"), mdx_invalid("<B>"), mdx_invalid("</C>"), mdx_invalid("</B>"), mdx_invalid("</A>")',
    ],
    [
      'the lines of the block with the error',
      'a\n\nb\nc <br>\nd\n\ne\n',
      'paragraph("a"), mdx_invalid("b\\nc <br>\\nd"), paragraph("e")',
    ],
  ])('keeps %s as text', async (_name, markdown, expected) => {
    expect(await docOf(markdown)).toBe(`doc(${expected})`)
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('parses what is around an error as usual', async () => {
    const markdown = '# Title\n\n<Chart />\n\na <br> b\n\n* c\n* d\n'

    expect(await docOf(markdown)).toBe(
      'doc(heading("Title"), mdx_jsx_flow, mdx_invalid("a <br> b"), ' +
        'bullet_list(list_item(paragraph("c")), list_item(paragraph("d"))))'
    )
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('keeps the indentation and the line endings of the text', async () => {
    const markdown = 'a\r\n\r\n  b <br>\r\n  c\r\n\r\nd\r\n'

    expect(await docOf(markdown)).toBe(
      'doc(paragraph("a"), mdx_invalid("  b <br>\\r\\n  c"), paragraph("d"))'
    )
  })

  it('says what is wrong, with no place in the text', async () => {
    await withEditor('a <br>\n\nb\n\n<Foo>\n', (editor) => {
      const { doc } = viewOf(editor).state
      expect(doc.child(0).attrs.message).toBe(
        'Expected a closing tag for `<br>` before the end of `paragraph`'
      )
      expect(doc.child(2).attrs.message).toBe(
        'Expected a closing tag for `<Foo>`'
      )
    })
  })

  it('gives positions in the whole text', async () => {
    const markdown = 'a\n\nb <br>\n\n<Chart n={1} />\n\nc *d*\n'
    const tree = await treeOf(markdown)

    const textOf = (node: TreeNode) =>
      markdown.slice(node.position!.start.offset, node.position!.end.offset)
    expect(tree.children!.map((node) => [node.type, textOf(node)])).toEqual([
      ['paragraph', 'a'],
      ['mdxInvalid', 'b <br>'],
      ['mdxJsxFlowElement', '<Chart n={1} />'],
      ['paragraph', 'c *d*'],
    ])
    const emphasis = tree.children![3]!.children![1]!
    expect(textOf(emphasis)).toBe('*d*')
    expect(emphasis.position!.start).toMatchObject({ line: 7, column: 3 })
  })

  it('stops after the number of attempts in the options', async () => {
    const markdown = 'a <br>\n\nb\n\nc <br>\n\nd\n\ne <br>\n\nf\n'
    const options = {
      config: (ctx: Editor['ctx']) =>
        ctx.set(remarkMdxRecoverPlugin.options.key, { maxAttempts: 2 }),
    }

    expect(await docOf(markdown, options)).toBe(
      'doc(mdx_invalid("a <br>"), paragraph("b"), mdx_invalid("c <br>"), ' +
        'mdx_invalid("d\\n\\ne <br>\\n\\nf"))'
    )
    expect(await roundTrip(markdown, options)).toBe(markdown)
  })

  it('recovers for a parser that is called directly', async () => {
    // A paste and a stream call the parser of the editor.
    await withEditor('', (editor) => {
      const doc = editor.ctx.get(parserCtx)('a\n\n<Foo>\n')
      expect(doc.toString()).toBe('doc(paragraph("a"), mdx_invalid("<Foo>"))')
    })
  })

  it('lets an error that is not about the text through', () => {
    const parse = () => {
      throw new TypeError('bug')
    }

    expect(() => parseWithRecovery('a', parse, 8)).toThrow('bug')
  })

  it('keeps the whole text for an error with no place', () => {
    const parse = () => {
      throw Object.assign(new Error('bad'), { reason: 'bad' })
    }

    expect(parseWithRecovery('\na\n\nb\n', parse, 8).children).toMatchObject([
      { type: 'mdxInvalid', value: 'a\n\nb', message: 'bad' },
    ])
  })
})
