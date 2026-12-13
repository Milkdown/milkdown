import type { Editor } from '@milkdown/core'
import type { Node } from '@milkdown/prose/model'

import { preserveSourceCtx } from '@milkdown/core'
import { updateImageCommand } from '@milkdown/preset-commonmark'
import { NodeSelection } from '@milkdown/prose/state'
import { callCommand } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import type { Options } from './test-utils'

import { markdownOf, viewOf, withEditor } from './test-utils'

const preserve: Options = {
  config: (ctx) => ctx.set(preserveSourceCtx, true),
}

const docAndMarkdown = (markdown: string, options?: Options) =>
  withEditor(
    markdown,
    (editor) => ({
      doc: viewOf(editor).state.doc,
      written: markdownOf(editor),
    }),
    options
  )

const firstInline = (doc: Node) => doc.child(0).child(0)

// Load the markdown, write it, and load what was written. Both loads must
// give the same document. Each load has a schema of its own, so the two
// are compared as JSON.
async function expectRoundTrip(markdown: string, options?: Options) {
  const first = await docAndMarkdown(markdown, options)
  const second = await docAndMarkdown(first.written, options)
  expect(second.doc.toJSON()).toEqual(first.doc.toJSON())
  return first
}

// MDX reads the label of an image as plain text: an expression gives its
// source without the braces, and an element gives the text in it. This is
// the alt that MDX compilers put on the `<img>`. The expression is not run.
const alts: [name: string, markdown: string, alt: string, written: string][] = [
  ['an expression', '![img {x}](a.png)\n', 'img x', '![img x](a.png)\n'],
  ['an element', '![a <b>c</b>](x.png)\n', 'a c', '![a c](x.png)\n'],
  [
    'an expression with braces in it',
    '![x { {a: 1} }](x.png)\n',
    'x  {a: 1} ',
    '![x  \\{a: 1} ](x.png)\n',
  ],
  [
    'an expression in an element',
    '![a <b>{"{"}</b>](x.png)\n',
    'a "{"',
    '![a "\\{"](x.png)\n',
  ],
  [
    'an expression of many lines',
    '![a {\n  1\n}](x.png)\n',
    'a \n1\n',
    '![a&#x20;\n1\n](x.png)\n',
  ],
  [
    'an expression with syntax characters',
    '![a {"]&amp;\\\\"}](x.png)\n',
    'a "]&amp;\\\\"',
    '![a "\\]\\&amp;\\\\\\\\"](x.png)\n',
  ],
  ['escaped braces', '![a \\{x\\}](x.png)\n', 'a {x}', '![a \\{x}](x.png)\n'],
  ['a reference', '![a {x}][r]\n\n[r]: x.png\n', 'a x', '![a x](x.png)\n'],
]

describe('mdx image alt', () => {
  it.each(alts)(
    'reads the alt of %s as MDX does',
    async (_name, markdown, alt, written) => {
      const result = await expectRoundTrip(markdown)

      expect(firstInline(result.doc).attrs.alt).toBe(alt)
      // The editor writes the alt, not the label. What it writes means the
      // same alt.
      expect(result.written).toBe(written)
    }
  )

  it.each(alts)(
    'keeps the text of %s with source preservation',
    async (_name, markdown) => {
      const result = await expectRoundTrip(markdown, preserve)

      expect(result.written).toBe(markdown)
    }
  )

  it('writes the alt of an image in a block that is edited', async () => {
    const written = await withEditor(
      '![img {x}](a.png) b\n',
      (editor) => {
        const view = viewOf(editor)
        view.dispatch(view.state.tr.insertText('!', 4))
        return markdownOf(editor)
      },
      preserve
    )

    expect(written).toBe('![img x](a.png) b!\n')
  })

  it.each([
    ['braces', 'a {b}', '![a \\{b}](a.png)\n\ntext\n'],
    ['a tag', 'a <b>', '![a \\<b>](a.png)\n\ntext\n'],
    ['a closing brace', 'a }', '![a }](a.png)\n\ntext\n'],
    ['a backslash', 'a \\{b', '![a \\\\\\{b](a.png)\n\ntext\n'],
  ])('escapes %s in an alt that is edited', async (_name, alt, expected) => {
    for (const options of [undefined, preserve]) {
      const written = await withEditor(
        '![img {x}](a.png)\n\ntext\n',
        (editor: Editor) => {
          const view = viewOf(editor)
          view.dispatch(
            view.state.tr.setSelection(NodeSelection.create(view.state.doc, 1))
          )
          expect(
            editor.action(callCommand(updateImageCommand.key, { alt }))
          ).toBe(true)
          return markdownOf(editor)
        },
        options
      )

      expect(written).toBe(expected)
      const reread = await docAndMarkdown(written, options)
      expect(firstInline(reread.doc).attrs.alt).toBe(alt)
    }
  })
})

describe('mdx title', () => {
  // A title is a string in MDX too. Its braces stay. The serializer of
  // remark-mdx escapes them all the same, and the escape reads back as
  // the brace.
  it.each([
    ['an image', '![a](x.png "t {x}")\n', '![a](x.png "t \\{x}")\n'],
    ['a link', '[a](x.png "t {x}")\n', '[a](x.png "t \\{x}")\n'],
  ])(
    'keeps the braces in the title of %s',
    async (_name, markdown, written) => {
      const result = await expectRoundTrip(markdown)
      const node = firstInline(result.doc)
      const title = node.isText ? node.marks[0]!.attrs.title : node.attrs.title

      expect(title).toBe('t {x}')
      expect(result.written).toBe(written)
      expect((await expectRoundTrip(markdown, preserve)).written).toBe(markdown)
    }
  )

  it('keeps an expression in the text of a link as a node', async () => {
    const markdown = '[a {x}](x.png)\n'
    const result = await expectRoundTrip(markdown)

    expect(result.doc.child(0).child(1).type.name).toBe('mdx_text_expression')
    expect(result.written).toBe(markdown)
  })
})
