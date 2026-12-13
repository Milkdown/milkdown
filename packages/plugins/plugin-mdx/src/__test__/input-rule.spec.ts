import type { Editor } from '@milkdown/core'

import { TextSelection } from '@milkdown/prose/state'
import { describe, expect, it } from 'vitest'

import type { MdxComponentSpec } from '..'

import { mdxComponentsConfig } from '..'
import { docOf, markdownOf, viewOf, withEditor } from './test-utils'

const options = {
  config: (ctx: Editor['ctx']) =>
    ctx.set(mdxComponentsConfig.key, {
      components: {
        Callout: {
          content: 'block',
          props: {
            type: {
              type: 'enum',
              options: ['info', 'warning'],
              default: 'info',
            },
            open: { type: 'boolean', default: true },
            count: { type: 'expression', default: { expression: '3' } },
            title: { type: 'string' },
          },
        },
        Chart: { content: 'none' },
        Kbd: { content: 'inline' },
        'Tabs.Item': { content: 'block' },
        'svg:rect': { content: 'none' },
        'my-icon': { content: 'none' },
      },
    }),
}

const select = (editor: Editor, pos: number) => {
  const view = viewOf(editor)
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
  )
}

/// Type `text` one character at a time, the way the view gets it from
/// the browser: the input rules see each character first.
const type = (editor: Editor, text: string) => {
  const view = viewOf(editor)
  for (const char of text) {
    const { from, to } = view.state.selection
    const insert = () => view.state.tr.insertText(char, from, to)
    const handled = view.someProp('handleTextInput', (f) =>
      f(view, from, to, char, insert)
    )
    if (!handled) view.dispatch(insert())
  }
}

/// Give the view `text` in one event, as an input method or a keyboard
/// with suggestions does.
const typeAtOnce = (editor: Editor, text: string) => {
  const view = viewOf(editor)
  const { from, to } = view.state.selection
  const insert = () => view.state.tr.insertText(text, from, to)
  const handled = view.someProp('handleTextInput', (f) =>
    f(view, from, to, text, insert)
  )
  if (!handled) view.dispatch(insert())
}

const docText = (editor: Editor) => viewOf(editor).state.doc.toString()

/// What the editor writes reads back as the same document.
const expectStable = async (editor: Editor) => {
  const markdown = markdownOf(editor)
  expect(await docOf(markdown, options)).toBe(docText(editor))
}

describe('insertMdxJsxInputRule', () => {
  it('makes a component with no content from a paragraph', async () => {
    await withEditor(
      'a\n\n<br />\n\nb\n',
      async (editor) => {
        select(editor, 4)
        type(editor, '<Chart />')
        expect(docText(editor)).toBe(
          'doc(paragraph("a"), mdx_jsx_flow, paragraph, paragraph("b"))'
        )

        // The cursor is in the paragraph after the element.
        type(editor, 'x')
        expect(docText(editor)).toBe(
          'doc(paragraph("a"), mdx_jsx_flow, paragraph("x"), paragraph("b"))'
        )
        expect(markdownOf(editor)).toBe('a\n\n<Chart />\n\nx\n\nb\n')
        await expectStable(editor)
      },
      options
    )
  })

  it('makes a component with blocks and puts the cursor in it', async () => {
    await withEditor(
      '',
      async (editor) => {
        type(editor, '<Callout/>')
        expect(docText(editor)).toBe('doc(mdx_jsx_flow(paragraph))')

        type(editor, 'x')
        expect(markdownOf(editor)).toBe(
          '<Callout type="info" open count={3}>\n  x\n</Callout>\n'
        )
        await expectStable(editor)
      },
      options
    )
  })

  it('makes an inline component in a line of its own', async () => {
    await withEditor(
      '',
      async (editor) => {
        type(editor, '<Kbd />')
        expect(docText(editor)).toBe('doc(paragraph(mdx_jsx_text))')

        // The cursor is after the element, not in it.
        type(editor, 'x')
        expect(docText(editor)).toBe('doc(paragraph(mdx_jsx_text, "x"))')
        expect(markdownOf(editor)).toBe('<Kbd />x\n')
        await expectStable(editor)
      },
      options
    )
  })

  it('makes an element in the line when there is other text', async () => {
    await withEditor(
      'ab\n',
      async (editor) => {
        select(editor, 2)
        type(editor, ' <Chart /> ')
        expect(docText(editor)).toBe('doc(paragraph("a ", mdx_jsx_text, " b"))')
        expect(markdownOf(editor)).toBe('a <Chart /> b\n')
        await expectStable(editor)
      },
      options
    )
  })

  it('makes an element in the line when there is text after the cursor', async () => {
    await withEditor(
      'b\n',
      async (editor) => {
        select(editor, 1)
        type(editor, '<Callout />')
        expect(docText(editor)).toBe('doc(paragraph(mdx_jsx_text, "b"))')
        expect(markdownOf(editor)).toBe(
          '<Callout type="info" open count={3} />b\n'
        )
        await expectStable(editor)
      },
      options
    )
  })

  it('makes an element in a heading', async () => {
    await withEditor(
      '# \n',
      (editor) => {
        select(editor, 1)
        type(editor, '<Chart />')
        expect(docText(editor)).toBe('doc(heading(mdx_jsx_text))')
      },
      options
    )
  })

  it('gives the element the marks of the text', async () => {
    await withEditor(
      '**a**\n',
      async (editor) => {
        select(editor, 2)
        type(editor, '<Kbd />')
        expect(docText(editor)).toBe(
          'doc(paragraph(strong("a"), strong(mdx_jsx_text)))'
        )
        expect(markdownOf(editor)).toBe('**a<Kbd />**\n')
      },
      options
    )
  })

  it('takes names with dots, a colon or dashes', async () => {
    await withEditor(
      '',
      async (editor) => {
        type(editor, '<Tabs.Item />')
        type(editor, 'x')
        expect(markdownOf(editor)).toBe('<Tabs.Item>\n  x\n</Tabs.Item>\n')
        await expectStable(editor)
      },
      options
    )
    await withEditor(
      'a\n',
      async (editor) => {
        select(editor, 2)
        type(editor, ' <svg:rect/> <my-icon />')
        expect(markdownOf(editor)).toBe('a <svg:rect /> <my-icon />\n')
        await expectStable(editor)
      },
      options
    )
  })

  it('keeps a tag that is not a component as text', async () => {
    await withEditor(
      '',
      (editor) => {
        type(editor, '<Other /> <constructor /> <Tabs />')
        expect(docText(editor)).toBe(
          'doc(paragraph("<Other /> <constructor /> <Tabs />"))'
        )
      },
      options
    )
  })

  it('keeps tags that are not narrow self-closing tags as text', async () => {
    await withEditor(
      '',
      (editor) => {
        type(editor, '<Chart> <Chart a /> <Chart  /> <.Chart />')
        expect(docText(editor)).toBe(
          'doc(paragraph("<Chart> <Chart a /> <Chart  /> <.Chart />"))'
        )
      },
      options
    )
  })

  it('does nothing in a code block', async () => {
    await withEditor(
      '```\nab\n```\n',
      (editor) => {
        select(editor, 2)
        type(editor, '<Kbd />')
        expect(docText(editor)).toBe('doc(code_block("a<Kbd />b"))')
      },
      options
    )
  })

  it('does nothing in inline code', async () => {
    await withEditor(
      '`ab`\n',
      (editor) => {
        select(editor, 2)
        type(editor, '<Kbd />')
        expect(docText(editor)).toBe('doc(paragraph(inlineCode("a<Kbd />b")))')
      },
      options
    )
  })

  it('keeps an inline leaf node that is in the tag', async () => {
    await withEditor(
      '\\<Ch{x}\n',
      (editor) => {
        select(editor, 5)
        type(editor, 'art />')
        expect(docText(editor)).toBe(
          'doc(paragraph("<Ch", mdx_text_expression, "art />"))'
        )
      },
      options
    )
  })

  it('keeps an inline leaf node right before the tag', async () => {
    await withEditor(
      'a {x}\n',
      async (editor) => {
        select(editor, 4)
        type(editor, '<Chart />')
        expect(docText(editor)).toBe(
          'doc(paragraph("a ", mdx_text_expression, mdx_jsx_text))'
        )
        expect(markdownOf(editor)).toBe('a {x}<Chart />\n')
        await expectStable(editor)
      },
      options
    )
  })

  it('does nothing when the tag goes across the edge of an element', async () => {
    await withEditor(
      '<Kbd>\\<Ch</Kbd>\n',
      (editor) => {
        // After the element.
        select(editor, 6)
        type(editor, 'art />')
        expect(docText(editor)).toBe(
          'doc(paragraph(mdx_jsx_text("<Ch"), "art />"))'
        )
      },
      options
    )
  })

  it('makes an element in an inline element', async () => {
    await withEditor(
      '<Kbd>a</Kbd>\n',
      (editor) => {
        select(editor, 3)
        type(editor, '<Kbd />')
        expect(docText(editor)).toBe(
          'doc(paragraph(mdx_jsx_text("a", mdx_jsx_text)))'
        )
      },
      options
    )
  })

  it('makes an element in the line in the first paragraph of a list item', async () => {
    await withEditor(
      '- a\n',
      (editor) => {
        select(editor, 4)
        // Clear the paragraph first.
        const view = viewOf(editor)
        view.dispatch(view.state.tr.delete(3, 4))
        type(editor, '<Chart />')
        expect(docText(editor)).toBe(
          'doc(bullet_list(list_item(paragraph(mdx_jsx_text))))'
        )
      },
      options
    )
  })

  it('reads a component that is added after the editor is created', async () => {
    await withEditor('', (editor) => {
      const Later: MdxComponentSpec = { content: 'none' }
      editor.ctx.update(mdxComponentsConfig.key, (prev) => ({
        ...prev,
        components: { ...prev.components, Later },
      }))
      type(editor, '<Later />')
      expect(markdownOf(editor)).toBe('<Later />\n')
    })
  })

  it('makes an element from a tag that comes in one event', async () => {
    await withEditor(
      '',
      (editor) => {
        typeAtOnce(editor, '<Kbd/>')
        expect(docText(editor)).toBe('doc(paragraph(mdx_jsx_text))')
      },
      options
    )
  })

  it('keeps as text a tag that starts after the start of one event', async () => {
    await withEditor(
      '',
      (editor) => {
        typeAtOnce(editor, 'Press <Kbd/>')
        expect(docText(editor)).toBe('doc(paragraph("Press <Kbd/>"))')
      },
      options
    )
  })

  it('keeps as text a tag in one event that replaces a selection', async () => {
    await withEditor(
      'abcdefgh\n',
      (editor) => {
        const view = viewOf(editor)
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(view.state.doc, 2, 9))
        )
        typeAtOnce(editor, 'x<Kbd/>')
        expect(docText(editor)).toBe('doc(paragraph("ax<Kbd/>"))')
      },
      options
    )
  })

  describe('a component with the name `br`', () => {
    const withBr = (br: MdxComponentSpec) => ({
      config: (ctx: Editor['ctx']) =>
        ctx.set(mdxComponentsConfig.key, { components: { br } }),
    })

    it('keeps as text a tag that would be read as an empty paragraph', async () => {
      await withEditor(
        '',
        (editor) => {
          type(editor, '<br />')
          expect(docText(editor)).toBe('doc(paragraph("<br />"))')
        },
        withBr({ content: 'none' })
      )
      await withEditor(
        '',
        (editor) => {
          type(editor, '<br />')
          expect(docText(editor)).toBe('doc(paragraph("<br />"))')
        },
        withBr({ content: 'inline' })
      )
    })

    it('makes an element when there is other text in the line', async () => {
      const options = withBr({ content: 'none' })
      await withEditor(
        'a\n',
        async (editor) => {
          select(editor, 2)
          type(editor, '<br />')
          expect(docText(editor)).toBe('doc(paragraph("a", mdx_jsx_text))')
          const markdown = markdownOf(editor)
          expect(await docOf(markdown, options)).toBe(docText(editor))
        },
        options
      )
    })

    it('makes an element when the component has default props', async () => {
      const options = withBr({
        content: 'none',
        props: { clear: { type: 'string', default: 'both' } },
      })
      await withEditor(
        '',
        async (editor) => {
          type(editor, '<br />')
          expect(docText(editor)).toBe('doc(mdx_jsx_flow, paragraph)')
          const markdown = markdownOf(editor)
          expect(markdown).toBe('<br clear="both" />\n')
          expect(await docOf(markdown, options)).toBe('doc(mdx_jsx_flow)')
        },
        options
      )
    })
  })
})
