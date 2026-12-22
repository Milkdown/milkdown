import { preserveSourceCtx } from '@milkdown/core'
import { mdx } from '@milkdown/plugin-mdx'
import { commonmark } from '@milkdown/preset-commonmark'
import { describe, expect, it } from 'vitest'

import { frontmatter, remarkFrontmatterPlugin } from '..'
import {
  docOf,
  load,
  markdownOf,
  press,
  select,
  selectionOf,
  type,
  viewOf,
  withEditor,
} from './test-utils'

const cursor = (pos: number) => ({ type: 'text', anchor: pos, head: pos })

describe.each([
  ['mdx before frontmatter', [commonmark, mdx, frontmatter]],
  ['frontmatter before mdx', [commonmark, frontmatter, mdx]],
])('frontmatter with %s', (_name, plugins) => {
  const options = { plugins }

  it('reads and writes the frontmatter', async () => {
    const markdown = '---\ntitle: a\n---\n\n# hi <Kbd>x</Kbd>\n'
    expect(await load(markdown, options)).toEqual({
      doc: 'doc(frontmatter("title: a"), heading("hi ", mdx_jsx_text("x")))',
      markdown,
    })
  })

  it('does not read JSX or expressions in the frontmatter', async () => {
    const markdown = '---\ntitle: <a> & {b}\nhtml: <br>\n---\n\ntext\n'
    expect(await load(markdown, options)).toEqual({
      doc: 'doc(frontmatter("title: <a> & {b}\\nhtml: <br>"), paragraph("text"))',
      markdown,
    })
  })

  it('reads fences after an error at the end as a thematic break', async () => {
    const markdown = 'intro\n\n---\nfoo: 1\n---\n\nc <br> d\n'
    expect(await load(markdown, options)).toEqual({
      doc: 'doc(paragraph("intro"), hr, heading("foo: 1"), mdx_invalid("c <br> d"))',
      markdown: 'intro\n\n***\n\n## foo: 1\n\nc <br> d\n',
    })
  })

  // `remarkMdxRecoverPlugin` parses the text after an invalid piece on
  // its own. For the parser that text starts a document, so fences at
  // its start are a matter. `remarkFrontmatterFirstPlugin` runs after
  // the parse, on the tree of all pieces, and makes it a code block.
  const recovered = 'a <br> b\n\n---\nfoo: 1\n---\n\nc\n'

  it('reads a matter after an invalid piece as a code block', async () => {
    const result = await withEditor(
      recovered,
      (editor) => ({
        doc: docOf(editor),
        attrs: viewOf(editor).state.doc.child(1).attrs,
        markdown: markdownOf(editor),
      }),
      options
    )
    expect(result).toEqual({
      doc: 'doc(mdx_invalid("a <br> b"), code_block("foo: 1"), paragraph("c"))',
      attrs: { language: 'yaml', meta: null },
      markdown: 'a <br> b\n\n```yaml\nfoo: 1\n```\n\nc\n',
    })
  })

  it('keeps the text of the matter with source preservation', async () => {
    const markdown = await withEditor(recovered, markdownOf, {
      ...options,
      config: (ctx) => ctx.set(preserveSourceCtx, true),
    })
    expect(markdown).toBe(recovered)
  })

  it('keeps the text of the matter when another block is edited', async () => {
    const markdown = await withEditor(
      recovered,
      (editor) => {
        const view = viewOf(editor)
        const end = view.state.doc.content.size - 1
        view.dispatch(view.state.tr.insertText('!', end))
        return markdownOf(editor)
      },
      { ...options, config: (ctx) => ctx.set(preserveSourceCtx, true) }
    )
    expect(markdown).toBe('a <br> b\n\n---\nfoo: 1\n---\n\nc!\n')
  })

  // The recovery drops the blank lines at the start of a piece and
  // parses the piece on its own. The matter is then the first child of
  // the root, but it does not start at the first byte of the document.
  // It becomes a code block. Without the recovery, the same text is a
  // thematic break and a heading: the piece is parsed alone, so its
  // text can read otherwise.
  it('reads a matter after a blank line at the start as a code block', async () => {
    const markdown = '\n---\nfoo: 1\n---\n\na <br> b\n'
    expect(await load(markdown, options)).toEqual({
      doc: 'doc(code_block("foo: 1"), mdx_invalid("a <br> b"))',
      markdown: '```yaml\nfoo: 1\n```\n\na <br> b\n',
    })
  })

  it('reads a frontmatter after a byte order mark with an invalid piece', async () => {
    const markdown = '\uFEFF---\nfoo: 1\n---\n\na <br> b\n'
    expect(await load(markdown, options)).toEqual({
      doc: 'doc(frontmatter("foo: 1"), mdx_invalid("a <br> b"))',
      markdown: '---\nfoo: 1\n---\n\na <br> b\n',
    })
  })

  // The text in a JSX element starts at the first column, so a matter
  // with `anywhere: true` can be there. The element does not allow a
  // frontmatter.
  it('reads a matter in a JSX element as a code block', async () => {
    const markdown = 'intro\n\n<Box>\n%%%\nx: 1\n%%%\n</Box>\n'
    const result = await withEditor(
      markdown,
      (editor) => {
        const { doc } = viewOf(editor).state
        doc.check()
        return { doc: doc.toString(), markdown: markdownOf(editor) }
      },
      {
        ...options,
        config: (ctx) =>
          ctx.set(remarkFrontmatterPlugin.options.key, [
            'yaml',
            { type: 'custom', fence: '%%%', anywhere: true },
          ]),
      }
    )
    expect(result).toEqual({
      doc: 'doc(paragraph("intro"), mdx_jsx_flow(code_block("x: 1")))',
      markdown: 'intro\n\n<Box>\n  ```custom\n  x: 1\n  ```\n</Box>\n',
    })
  })

  it('keeps the frontmatter at the start with an invalid piece', async () => {
    const markdown = '---\nx: 1\n---\n\n' + recovered
    expect(await load(markdown, options)).toEqual({
      doc: 'doc(frontmatter("x: 1"), mdx_invalid("a <br> b"), code_block("foo: 1"), paragraph("c"))',
      markdown: '---\nx: 1\n---\n\na <br> b\n\n```yaml\nfoo: 1\n```\n\nc\n',
    })
  })

  it('works with the caret and select plugins of MDX', async () => {
    await withEditor(
      '---\na: 1\n---\n\n<Kbd>x</Kbd> body\n',
      (editor) => {
        // The first selection is at the start of the body.
        expect(selectionOf(editor)).toEqual(cursor(7))
        // Backspace there moves the cursor into the frontmatter.
        expect(press(editor, 'Backspace')).toBe(true)
        expect(selectionOf(editor)).toEqual(cursor(5))
        // The arrow keys stay with the caret plugin of MDX.
        select(editor, 9)
        press(editor, 'ArrowLeft')
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a: 1"), paragraph(mdx_jsx_text("x"), " body"))'
        )
        // A delete across the end of the frontmatter keeps the JSX.
        select(editor, 3, 11)
        press(editor, 'Backspace')
        expect(docOf(editor)).toBe('doc(frontmatter("a:"), paragraph("body"))')
        expect(markdownOf(editor)).toBe('---\na:\n---\n\nbody\n')
      },
      options
    )
  })

  it('makes a frontmatter from --- with MDX', async () => {
    await withEditor(
      '',
      (editor) => {
        type(editor, '---')
        expect(docOf(editor)).toBe('doc(frontmatter, paragraph)')
        type(editor, 'a: <b>')
        expect(markdownOf(editor)).toBe('---\na: <b>\n---\n')
      },
      options
    )
  })
})
