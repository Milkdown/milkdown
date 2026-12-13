import type { Editor } from '@milkdown/core'

import { parserCtx, remarkCtx } from '@milkdown/core'
import { describe, expect, it, vi } from 'vitest'

import type { MdxInvalidError } from '..'

import { mdxInvalidConfig, remarkMdxRecoverPlugin } from '..'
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

  it('counts the line of an error from the first line of the text', async () => {
    expect(await docOf('\n\n<Foo a=>\n\n# Heading\n')).toBe(
      'doc(mdx_invalid("<Foo a=>"), heading("Heading"))'
    )
  })

  it.each([
    [
      'above an error',
      '- first\n\n  a <br>\n\nb\n',
      'doc(mdx_invalid("- first\\n\\n  a <br>"), paragraph("b"))',
    ],
    [
      'below an error',
      '- a <br>\n\n  last\n\nb\n',
      'doc(mdx_invalid("- a <br>\\n\\n  last"), paragraph("b"))',
    ],
    [
      'on both sides of an error',
      '- first\n\n  a <br>\n\n  last\n\n  - more\n',
      'doc(mdx_invalid("- first\\n\\n  a <br>\\n\\n  last\\n\\n  - more"))',
    ],
  ])(
    'keeps the indented text of a list item %s with the item',
    async (_name, markdown, doc) => {
      expect(await docOf(markdown)).toBe(doc)
      expect(await roundTrip(markdown)).toBe(markdown)
    }
  )

  it('leaves indented text with no item above it a block of its own', async () => {
    const markdown = 'a <br>\n\n  [id]: /url\n\n[link][id]\n'

    expect(await docOf(markdown)).toBe(
      'doc(mdx_invalid("a <br>"), paragraph(link("link")))'
    )
  })

  it('keeps the indented text of a footnote with the footnote', async () => {
    const markdown = '[^1]: a <br>\n\n    b\n\nc\n'

    expect(await docOf(markdown)).toBe(
      'doc(mdx_invalid("[^1]: a <br>\\n\\n    b"), paragraph("c"))'
    )
  })

  it.each([
    [
      'below the error',
      '[link][id]\n\na <br>\n\n[id]: https://example.com\n',
      'doc(paragraph(link("link")), mdx_invalid("a <br>"))',
      '[link](https://example.com)\n\na <br>\n',
    ],
    [
      'above the error',
      '[id]: https://example.com\n\na <br>\n\n[link][id] and [id]\n',
      'doc(mdx_invalid("a <br>"), paragraph(link("link"), " and ", link("id")))',
      'a <br>\n\n[link](https://example.com) and [id](https://example.com)\n',
    ],
  ])(
    'reads a reference with a definition %s as a link',
    async (_name, markdown, doc, written) => {
      expect(await docOf(markdown)).toBe(doc)
      expect(await roundTrip(markdown)).toBe(written)
    }
  )

  it('keeps the positions of a part that got a definition', async () => {
    const markdown = '[id]: /x\n\na <br>\n\nb\n\n[c][id]\n'
    const tree = await treeOf(markdown)
    const last = tree.children!.at(-1)!

    expect(last.type).toBe('paragraph')
    expect(
      markdown.slice(last.position!.start.offset, last.position!.end.offset)
    ).toBe('[c][id]')
  })

  it('leaves a part alone that would take a definition as its text', async () => {
    // The code block is still open at the end of its part.
    const markdown = '[id]: /x\n\na <br>\n\n```\n[c][id]\n'

    expect(await docOf(markdown)).toBe(
      'doc(mdx_invalid("a <br>"), code_block("[c][id]"))'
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

  it('formats the message with what the parser said', async () => {
    const seen: MdxInvalidError[] = []
    await withEditor(
      'a <br>\n\nb\n\nc {d\n',
      (editor) => {
        const { doc } = viewOf(editor).state
        expect(doc.child(0).attrs.message).toBe('[end-tag-mismatch]')
        expect(doc.child(2).attrs.message).toBe('[unexpected-eof]')
      },
      {
        config: (ctx) => {
          ctx.update(mdxInvalidConfig.key, (prev) => ({
            ...prev,
            formatMessage: (error) => {
              seen.push(error)
              return `[${error.ruleId}]`
            },
          }))
        },
      }
    )

    expect(seen).toContainEqual({
      reason: 'Expected a closing tag for `<br>` before the end of `paragraph`',
      ruleId: 'end-tag-mismatch',
      source: 'mdast-util-mdx-jsx',
    })
    expect(seen).toContainEqual({
      reason:
        'Unexpected end of file in expression, expected a corresponding closing brace for `{`',
      ruleId: 'unexpected-eof',
      source: 'micromark-extension-mdx-expression',
    })
  })

  it('keeps the message of the parser when the format gives no text', async () => {
    await withEditor(
      'a <br>\n',
      (editor) => {
        expect(viewOf(editor).state.doc.child(0).attrs.message).toBe(
          'Expected a closing tag for `<br>` before the end of `paragraph`'
        )
      },
      {
        config: (ctx) => {
          ctx.update(mdxInvalidConfig.key, (prev) => ({
            ...prev,
            formatMessage: () => undefined as unknown as string,
          }))
        },
      }
    )
  })

  it('keeps the message of the parser when the format throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await withEditor(
        'a <br>\n',
        (editor) => {
          expect(viewOf(editor).state.doc.child(0).attrs.message).toBe(
            'Expected a closing tag for `<br>` before the end of `paragraph`'
          )
          expect(error).toHaveBeenCalled()
        },
        {
          config: (ctx) => {
            ctx.update(mdxInvalidConfig.key, (prev) => ({
              ...prev,
              formatMessage: () => {
                throw new Error('format failed')
              },
            }))
          },
        }
      )
    } finally {
      error.mockRestore()
    }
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

  it('keeps the text of nested components past the number of attempts', async () => {
    const markdown = 'a\n\n<A>\n\n<B>\n\nb {\n\n</B>\n\nc\n\n</A>\n\nd\n'
    const options = {
      config: (ctx: Editor['ctx']) =>
        ctx.set(remarkMdxRecoverPlugin.options.key, { maxAttempts: 2 }),
    }

    // The part before the error is parsed first, and it uses up the
    // attempts. What is left fails as a whole and is kept as one node.
    expect(await docOf(markdown, options)).toBe(
      'doc(mdx_invalid("a\\n\\n<A>"), mdx_invalid("<B>"), mdx_invalid("b {"), ' +
        'mdx_invalid("</B>\\n\\nc\\n\\n</A>\\n\\nd"))'
    )
    expect(await roundTrip(markdown, options)).toBe(markdown)
  })

  it('keeps all of a text with more errors than attempts', async () => {
    const blocks = Array.from({ length: 40 }, (_, index) => [
      `p${index}`,
      [`<A${index}>`, `</B${index}>`, `c {${index}`, `d {${index} +}`][
        index % 4
      ]!,
    ]).flat()
    const markdown = `${blocks.join('\n\n')}\n`

    await withEditor(markdown, (editor) => {
      const { doc } = viewOf(editor).state
      const invalid: string[] = []
      doc.forEach((node) => {
        if (node.type.name === 'mdx_invalid') invalid.push(node.textContent)
      })
      // One node for each of the first 32 errors, and one for the rest.
      expect(invalid).toEqual([
        ...blocks.filter((_, index) => index % 2 === 1).slice(0, 32),
        blocks.slice(64).join('\n\n'),
      ])
    })
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('keeps all of a text with errors in components past the attempts', async () => {
    const blocks = Array.from(
      { length: 12 },
      (_, index) => `<S${index}>\n\na${index} {\n\nb${index}\n\n</S${index}>`
    )
    const markdown = `${blocks.join('\n\n')}\n`
    // Each component takes three attempts: the error, then the opening
    // tag, then the closing tag.
    const parts = Array.from(
      { length: 10 },
      (_, index) =>
        `mdx_invalid("<S${index}>"), mdx_invalid("a${index} {"), ` +
        `paragraph("b${index}"), mdx_invalid("</S${index}>")`
    )
    const rest = blocks.slice(10).join('\n\n').replace('<S10>\n\na10 {\n\n', '')

    expect(await docOf(markdown)).toBe(
      `doc(${parts.join(', ')}, mdx_invalid("<S10>"), ` +
        `mdx_invalid("a10 {"), mdx_invalid(${JSON.stringify(rest)}))`
    )
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('gives nodes that cover the text past the attempts', async () => {
    const errors = ['<A>', '</B>', 'c {', 'd {1 +}']
    const blocks = Array.from(
      { length: 16 },
      (_, index) =>
        `<S>\n  e${index}\n\n  ${errors[index % 4]}\n\n  * f${index}\n</S>`
    )
    const markdown = `${blocks.join('\n\n')}\n`
    const tree = await treeOf(markdown)

    // Between the nodes there is only white space, and an invalid node
    // has the text of its place.
    let end = 0
    for (const node of tree.children!) {
      const { start, end: to } = node.position!
      expect(markdown.slice(end, start.offset).trim()).toBe('')
      if (node.type === 'mdxInvalid')
        expect(node.value).toBe(markdown.slice(start.offset, to.offset))
      end = to.offset
    }
    expect(markdown.slice(end).trim()).toBe('')
    expect(tree.children!.at(-1)!.type).toBe('mdxInvalid')
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  // A valid block between the tags of a broken component is a block of
  // the document, and the serializer writes it with no indentation. The
  // text and the document stay the same, the bytes do not.
  const broken =
    '<S>\n  intro\n\n  <Box>\n\n  text\n\n  </Other>\n\n  outro\n</S>\n'

  it('keeps the text of a valid block in a broken component', async () => {
    const doc =
      'doc(mdx_invalid("<S>\\n  intro"), mdx_invalid("  <Box>"), paragraph("text"), ' +
      'mdx_invalid("  </Other>"), mdx_invalid("  outro\\n</S>"))'
    const written = await roundTrip(broken)

    expect(await docOf(broken)).toBe(doc)
    expect(written).toBe(broken.replace('\n  text\n', '\ntext\n'))
    expect(await docOf(written)).toBe(doc)
  })

  // Not decided yet: the indentation is lost.
  it.fails('keeps the indentation of a valid block in a broken component', async () => {
    expect(await roundTrip(broken)).toBe(broken)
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
