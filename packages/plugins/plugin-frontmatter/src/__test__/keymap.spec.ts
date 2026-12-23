import { mdx } from '@milkdown/plugin-mdx'
import { commonmark } from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { browser } from '@milkdown/prose'
import { NodeSelection } from '@milkdown/prose/state'
import { describe, expect, it } from 'vitest'

import { frontmatter, frontmatterBodySelection } from '..'
import {
  docOf,
  historyPlugin,
  markdownOf,
  press,
  select,
  selectionOf,
  type,
  undoIn,
  viewOf,
  withEditor,
} from './test-utils'

const plugins = [commonmark, gfm, mdx, frontmatter, historyPlugin]
const options = { plugins }
const cursor = (pos: number) => ({ type: 'text', anchor: pos, head: pos })
const matter = '---\na: 1\n---\n\n'
// The end of the text of `frontmatter("a: 1")`.
const END = 5

// Put the selection at the start of the body, as `Selection.atStart`
// would do in a document with no frontmatter.
const selectBodyStart = (editor: Parameters<typeof docOf>[0]) => {
  const view = viewOf(editor)
  view.dispatch(
    view.state.tr.setSelection(frontmatterBodySelection(view.state.doc))
  )
}

// Backspace at the start of the first block of the body. Each row gives
// the body, then the document, the selection and the markdown after the
// key.
const rows: [string, string, string, object, string][] = [
  [
    'paragraph',
    'body',
    'doc(frontmatter("a: 1"), paragraph("body"))',
    cursor(END),
    `${matter}body\n`,
  ],
  [
    'empty paragraph with a block after it',
    '<br />\n\nnext',
    'doc(frontmatter("a: 1"), paragraph("next"))',
    cursor(END),
    `${matter}next\n`,
  ],
  [
    'empty paragraph as the only block',
    '<br />',
    'doc(frontmatter("a: 1"), paragraph)',
    cursor(END),
    '---\na: 1\n---\n',
  ],
  [
    'heading of level 1',
    '# body',
    'doc(frontmatter("a: 1"), paragraph("body"))',
    cursor(7),
    `${matter}body\n`,
  ],
  [
    'heading of level 2',
    '## body',
    'doc(frontmatter("a: 1"), heading("body"))',
    cursor(7),
    `${matter}# body\n`,
  ],
  [
    'code block',
    '```js\nbody\n```',
    'doc(frontmatter("a: 1"), code_block("body"))',
    cursor(END),
    `${matter}\`\`\`js\nbody\n\`\`\`\n`,
  ],
  [
    'bullet list',
    '- body\n- two',
    'doc(frontmatter("a: 1"), paragraph("body"), bullet_list(list_item(paragraph("two"))))',
    cursor(7),
    `${matter}body\n\n- two\n`,
  ],
  [
    'ordered list',
    '1. body',
    'doc(frontmatter("a: 1"), paragraph("body"))',
    cursor(7),
    `${matter}body\n`,
  ],
  [
    'blockquote',
    '> body',
    'doc(frontmatter("a: 1"), blockquote(paragraph("body")))',
    cursor(END),
    `${matter}> body\n`,
  ],
  [
    'paragraph that starts with an image',
    '![a](b.png) x',
    'doc(frontmatter("a: 1"), paragraph(image, " x"))',
    cursor(END),
    `${matter}![a](b.png) x\n`,
  ],
  [
    'JSX element of the flow',
    '<Callout>\n  x\n</Callout>',
    'doc(frontmatter("a: 1"), mdx_jsx_flow(paragraph("x")))',
    cursor(END),
    `${matter}<Callout>\n  x\n</Callout>\n`,
  ],
  [
    'selected thematic break',
    '***\n\nx',
    'doc(frontmatter("a: 1"), paragraph("x"))',
    cursor(7),
    `${matter}x\n`,
  ],
]

describe('frontmatterKeymap', () => {
  it.each(rows)(
    'Backspace at the start of a %s',
    async (_name, body, doc, selection, markdown) => {
      await withEditor(
        `${matter}${body}\n`,
        (editor) => {
          const before = docOf(editor)
          const markdownBefore = markdownOf(editor)
          selectBodyStart(editor)
          expect(press(editor, 'Backspace')).toBe(true)
          expect(docOf(editor)).toBe(doc)
          expect(selectionOf(editor)).toEqual(selection)
          expect(markdownOf(editor)).toBe(markdown)

          // A move of the cursor only is no step of the history.
          const changed = markdownBefore !== markdown
          expect(undoIn(editor)).toBe(changed)
          expect(docOf(editor)).toBe(before)
        },
        options
      )
    }
  )

  it('leaves a table to the browser, as without a frontmatter', async () => {
    await withEditor(
      `${matter}| a | b |\n| - | - |\n| c | d |\n`,
      (editor) => {
        const before = docOf(editor)
        selectBodyStart(editor)
        expect(selectionOf(editor)).toEqual(cursor(10))
        expect(press(editor, 'Backspace')).toBe(false)
        expect(docOf(editor)).toBe(before)
      },
      options
    )
  })

  it('selects the thematic break as without a frontmatter', async () => {
    await withEditor(
      `${matter}***\n\nx\n`,
      (editor) => {
        selectBodyStart(editor)
        expect(viewOf(editor).state.selection).toBeInstanceOf(NodeSelection)
      },
      options
    )
  })

  it.each(['Mod-Backspace', 'Shift-Backspace'])(
    'handles %s like Backspace',
    async (key) => {
      await withEditor(
        `${matter}body\n`,
        (editor) => {
          selectBodyStart(editor)
          const [mod, name] = key.split('-')
          const init =
            mod === 'Shift'
              ? { shiftKey: true }
              : browser.mac
                ? { metaKey: true }
                : { ctrlKey: true }
          expect(press(editor, name!, init)).toBe(true)
          expect(docOf(editor)).toBe(
            'doc(frontmatter("a: 1"), paragraph("body"))'
          )
          expect(selectionOf(editor)).toEqual(cursor(END))
        },
        options
      )
    }
  )

  it('keeps Backspace in the body as it was', async () => {
    await withEditor(
      `${matter}one\n\ntwo\n`,
      (editor) => {
        select(editor, 12)
        expect(press(editor, 'Backspace')).toBe(true)
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a: 1"), paragraph("onetwo"))'
        )
        expect(selectionOf(editor)).toEqual(cursor(10))
      },
      options
    )
  })

  it('does nothing at the start of a frontmatter with text', async () => {
    await withEditor(
      `${matter}body\n`,
      (editor) => {
        select(editor, 1)
        expect(press(editor, 'Backspace')).toBe(false)
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a: 1"), paragraph("body"))'
        )
        expect(selectionOf(editor)).toEqual(cursor(1))
      },
      options
    )
  })

  it('removes an empty frontmatter', async () => {
    await withEditor(
      '---\n---\n\nbody\n',
      (editor) => {
        select(editor, 1)
        expect(press(editor, 'Backspace')).toBe(true)
        expect(docOf(editor)).toBe('doc(paragraph("body"))')
        expect(selectionOf(editor)).toEqual(cursor(1))
        expect(markdownOf(editor)).toBe('body\n')

        expect(undoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe('doc(frontmatter, paragraph("body"))')
        expect(markdownOf(editor)).toBe('---\n---\n\nbody\n')
      },
      options
    )
  })

  it.each(['Mod-Backspace', 'Shift-Backspace'])(
    'removes a new frontmatter on %s right after the input rule',
    async (key) => {
      await withEditor(
        '',
        (editor) => {
          type(editor, '---')
          expect(docOf(editor)).toBe('doc(frontmatter, paragraph)')
          const init =
            key === 'Shift-Backspace'
              ? { shiftKey: true }
              : browser.mac
                ? { metaKey: true }
                : { ctrlKey: true }
          expect(press(editor, 'Backspace', init)).toBe(true)
          expect(docOf(editor)).toBe('doc(paragraph)')
          expect(selectionOf(editor)).toEqual(cursor(1))
        },
        options
      )
    }
  )

  it('does not pull the body in on Delete at the end', async () => {
    await withEditor(
      `${matter}body\n`,
      (editor) => {
        select(editor, END)
        press(editor, 'Delete')
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a: 1"), paragraph("body"))'
        )
        expect(selectionOf(editor)).toEqual(cursor(END))
      },
      options
    )
  })

  it('does not run in a document with no frontmatter', async () => {
    await withEditor(
      'one\n\ntwo\n',
      (editor) => {
        select(editor, 1)
        press(editor, 'Backspace')
        expect(docOf(editor)).toBe('doc(paragraph("one"), paragraph("two"))')
        expect(selectionOf(editor)).toEqual(cursor(1))
      },
      options
    )
  })
})
