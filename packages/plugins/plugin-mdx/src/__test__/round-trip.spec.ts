import { parserCtx } from '@milkdown/core'
import { Node } from '@milkdown/prose/model'
import { describe, expect, it } from 'vitest'

import { docOf, markdownOf, roundTrip, viewOf, withEditor } from './test-utils'

describe('mdx round trip', () => {
  it.each([
    ['an import', 'import { Chart } from "./chart"\n\n# Title\n'],
    ['an export', 'export const meta = { title: "a" }\n\ntext\n'],
    ['a statement with a blank line', 'export const a = {\n\n}\n\ntext\n'],
    ['a flow expression', '{props.children}\n'],
    ['a flow expression of many lines', '{\n  1 +\n  2\n}\n'],
    ['a text expression', 'a {1 + 1} b\n'],
    ['an empty text expression', 'a {} b\n'],
    ['a flow element', '<Callout>\n  text\n</Callout>\n'],
    ['a flow element with no content', '<Chart />\n'],
    ['a text element', 'press <Kbd>Ctrl</Kbd> now\n'],
    ['a text element with no content', 'a <Icon /> b\n'],
    ['a text element alone on its line', '<a>b</a>\n'],
    ['a string attribute', '<Callout title="x">\n  text\n</Callout>\n'],
    ['an attribute with no value', '<Details open>\n  text\n</Details>\n'],
    ['an expression attribute', '<Chart count={3} data={[1, 2]} />\n'],
    ['a spread attribute', '<Chart {...rest} />\n'],
    [
      'every kind of attribute',
      '<Chart title="x" count={3} {...rest} open />\n',
    ],
    ['a fragment', '<>x</>\n'],
    ['a flow fragment', '<>\n  x\n</>\n'],
    ['a name with a dot', '<Tabs.Item>\n  text\n</Tabs.Item>\n'],
    ['a name with a namespace', '<svg:rect />\n'],
    ['nested flow elements', '<Tabs>\n  <Tab>\n    text\n  </Tab>\n</Tabs>\n'],
    ['nested text elements', '<A><B>x</B></A>\n'],
    ['a list in an element', '<Callout>\n  * a\n  * b\n</Callout>\n'],
    [
      'a code block in an element',
      '<Callout>\n  ```js\n  const a = 1\n\n    b\n  ```\n</Callout>\n',
    ],
    [
      'blocks in an element',
      '<Callout>\n  # Title\n\n  > quote\n\n  text\n</Callout>\n',
    ],
    ['an element in a list', '* a\n\n  <Chart />\n'],
    ['an element that starts a list item', '* <Chart />\n'],
    ['an element in a blockquote', '> <Callout>\n>   text\n> </Callout>\n'],
    ['escaped syntax characters', 'a \\{ b \\< c\n'],
    [
      'a flow expression of many lines in an element',
      '<A>\n  {\n    1 +\n\n    2\n  }\n</A>\n',
    ],
    [
      'a flow expression of many lines in nested elements',
      '<A>\n  <B>\n    {\n      a(\n        b\n      )\n    }\n  </B>\n</A>\n',
    ],
    [
      'a text expression of many lines in an element',
      '<A>\n  a {1 +\n    2} b\n</A>\n',
    ],
    [
      'a flow expression of many lines in an element in a blockquote',
      '> <A>\n>   {\n>     1 +\n>     2\n>   }\n> </A>\n',
    ],
    [
      'a flow expression of many lines in a list in an element',
      '<A>\n  * a\n\n    {\n      1 +\n      2\n    }\n</A>\n',
    ],
    [
      'an attribute of many lines in nested elements',
      '<A>\n  <B\n    c={[\n      1\n    ]}\n    d="e"\n  />\n</A>\n',
    ],
  ])('keeps %s', async (_name, markdown) => {
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it.each([
    [
      'blank lines around the content of an element',
      '<Callout>\n\n- a\n- b\n\n```js\ncode\n```\n\n</Callout>\n',
      '<Callout>\n  - a\n  - b\n\n  ```js\n  code\n  ```\n</Callout>\n',
    ],
    [
      'single quotes of an attribute',
      "<Callout title='x' />\n",
      '<Callout title="x" />\n',
    ],
    ['an empty pair of tags', '<Chart></Chart>\n', '<Chart />\n'],
  ])('normalizes %s', async (_name, markdown, expected) => {
    expect(await roundTrip(markdown)).toBe(expected)
    expect(await roundTrip(expected)).toBe(expected)
  })

  it('reads each kind of node', async () => {
    const markdown = [
      'import a from "b"',
      '{a}',
      'x {1} <Kbd>y</Kbd>',
      '<Callout>\n  z\n</Callout>',
    ].join('\n\n')

    expect(await docOf(markdown)).toBe(
      'doc(mdx_esm("import a from \\"b\\""), mdx_flow_expression("a"), ' +
        'paragraph("x ", mdx_text_expression, " ", mdx_jsx_text("y")), ' +
        'mdx_jsx_flow(paragraph("z")))'
    )
  })

  it('keeps only the source of an attribute', async () => {
    await withEditor(
      '<Chart count={3} {...rest} title="x" open />\n',
      (editor) => {
        const node = viewOf(editor).state.doc.child(0)
        expect(node.attrs).toEqual({
          name: 'Chart',
          attributes: [
            {
              type: 'mdxJsxAttribute',
              name: 'count',
              value: { type: 'mdxJsxAttributeValueExpression', value: '3' },
            },
            { type: 'mdxJsxExpressionAttribute', value: '...rest' },
            { type: 'mdxJsxAttribute', name: 'title', value: 'x' },
            { type: 'mdxJsxAttribute', name: 'open', value: null },
          ],
        })
      }
    )
  })

  it.each([
    [
      'a flow expression',
      '<A>\n{\n1 +\n  2\n}\n</A>\n',
      'doc(mdx_jsx_flow(mdx_flow_expression("\\n1 +\\n2\\n")))',
      '<A>\n  {\n    1 +\n    2\n  }\n</A>\n',
    ],
    [
      'a flow expression that is indented more than its element',
      '<A>\n    {\n        1 +\n      2\n    }\n</A>\n',
      'doc(mdx_jsx_flow(mdx_flow_expression("\\n  1 +\\n2\\n")))',
      '<A>\n  {\n      1 +\n    2\n  }\n</A>\n',
    ],
    [
      'a text expression',
      '<A>\n  a {1 +\n  2} b\n</A>\n',
      'doc(mdx_jsx_flow(paragraph("a ", mdx_text_expression, " b")))',
      '<A>\n  a {1 +\n    2} b\n</A>\n',
    ],
  ])(
    'keeps the indent of %s in an element the same from the first write on',
    async (_name, markdown, doc, expected) => {
      expect(await docOf(markdown)).toBe(doc)
      const written = await roundTrip(markdown)
      expect(written).toBe(expected)
      expect(await roundTrip(written)).toBe(written)
    }
  )

  it('reads an expression the same after text that is not valid', async () => {
    const markdown = '\n\n{\n    1\n}\n'
    const fresh = await docOf(markdown)
    expect(fresh).toBe('doc(mdx_flow_expression("\\n  1\\n"))')

    // The tag has white space before it at the offset that the
    // expression of the next text starts at.
    await withEditor('  <A></B>\n', (editor) => {
      const parser = editor.ctx.get(parserCtx)
      expect(parser(markdown).toString()).toBe(fresh)
    })
  })

  it('survives a trip through JSON', async () => {
    const markdown =
      '<Callout title="x" count={3} {...rest}>\n  a <Kbd k={1}>b</Kbd> {c}\n</Callout>\n'
    await withEditor(markdown, (editor) => {
      const { doc, schema } = viewOf(editor).state
      const json = JSON.parse(JSON.stringify(doc.toJSON()))
      expect(Node.fromJSON(schema, json).eq(doc)).toBe(true)
    })
  })

  it('escapes syntax characters that are typed', async () => {
    const markdown = await withEditor('a\n', (editor) => {
      const view = viewOf(editor)
      view.dispatch(view.state.tr.insertText(' {b} <c> </d>', 2))
      return markdownOf(editor)
    })

    expect(await docOf(markdown)).toBe('doc(paragraph("a {b} <c> </d>"))')
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('writes an autolink as a link', async () => {
    const markdown = await withEditor(
      '[https://a.com](https://a.com)\n',
      markdownOf
    )

    expect(markdown).toBe('[https://a.com](https://a.com)\n')
  })
})
