import { Editor, editorViewCtx } from '@milkdown/core'
import { afterEach, describe, expect, it } from 'vitest'

import { commonmark, imageSchema, inlineCodeSchema } from '..'

describe('commonmark input rule edge cases', () => {
  const editors: Editor[] = []

  async function createEditor() {
    const editor = Editor.make()
    editor.use(commonmark)
    editors.push(editor)
    await editor.create()
    return editor
  }

  afterEach(async () => {
    await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
  })

  async function typeText(text: string) {
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)
    for (const char of text) {
      const { from } = view.state.selection
      const handled = view.someProp('handleTextInput', (f) =>
        f(view, from, from, char, () => view.state.tr.insertText(char))
      )
      if (!handled) view.dispatch(view.state.tr.insertText(char))
    }
    return editor
  }

  function textWithMark(editor: Editor, markName: string) {
    const result: string[] = []
    editor.ctx.get(editorViewCtx).state.doc.descendants((node) => {
      if (node.isText && node.marks.some((mark) => mark.type.name === markName))
        result.push(node.text ?? '')
    })
    return result
  }

  describe('strongInputRule', () => {
    it('allows underscores inside ** and asterisks inside __', async () => {
      const starEditor = await typeText('**foo_bar**')
      expect(textWithMark(starEditor, 'strong')).toEqual(['foo_bar'])

      const underEditor = await typeText('__foo*bar__')
      expect(textWithMark(underEditor, 'strong')).toEqual(['foo*bar'])
    })

    it('preserves soft line breaks inside strong spans', async () => {
      const editor = await typeText('**a\nb**')
      expect(textWithMark(editor, 'strong')).toEqual(['a\nb'])
    })

    it('rejects mismatched delimiters', async () => {
      const a = await typeText('**foo__')
      expect(textWithMark(a, 'strong')).toEqual([])

      const b = await typeText('__foo**')
      expect(textWithMark(b, 'strong')).toEqual([])
    })

    it('does not absorb adjacent delimiter characters into strong content', async () => {
      const tripleStar = await typeText('***foo**')
      expect(tripleStar.ctx.get(editorViewCtx).state.doc.textContent).toBe(
        '*foo'
      )
      expect(textWithMark(tripleStar, 'strong')).toEqual(['foo'])
      expect(textWithMark(tripleStar, 'emphasis')).toEqual([])

      const boldItalic = await typeText('***foo***')
      expect(textWithMark(boldItalic, 'strong')).toEqual(['foo'])
      expect(textWithMark(boldItalic, 'emphasis')).toEqual(['foo'])

      const tripleUnder = await typeText('___foo__')
      expect(tripleUnder.ctx.get(editorViewCtx).state.doc.textContent).toBe(
        '___foo__'
      )
      expect(textWithMark(tripleUnder, 'strong')).toEqual([])
    })

    it('rejects spaces adjacent to delimiters while preserving inline leaf nodes', async () => {
      const a = await typeText('** foo **')
      expect(textWithMark(a, 'strong')).toEqual([])

      const b = await typeText('__ foo __')
      expect(textWithMark(b, 'strong')).toEqual([])

      const c = await createEditor()
      const view = c.ctx.get(editorViewCtx)
      const img = imageSchema.type(c.ctx).create({ src: 'a.png', alt: 'a' })
      view.dispatch(
        view.state.tr.replaceWith(1, 1, [
          view.state.schema.text('**'),
          img,
          view.state.schema.text('caption*'),
        ])
      )
      const { from } = view.state.selection
      const handled = view.someProp('handleTextInput', (f) =>
        f(view, from, from, '*', () => view.state.tr.insertText('*'))
      )
      if (!handled) view.dispatch(view.state.tr.insertText('*'))
      expect(textWithMark(c, 'strong')).toEqual(['caption'])
    })
  })

  describe('emphasisStarInputRule', () => {
    it('does not trigger on spaced multiplication expressions', async () => {
      const editor = await typeText('2 * 3 *')
      expect(textWithMark(editor, 'emphasis')).toEqual([])
    })

    it('still triggers on valid *emphasis*', async () => {
      const editor = await typeText('*hello world*')
      expect(textWithMark(editor, 'emphasis')).toEqual(['hello world'])
    })
  })

  describe('backslash escapes', () => {
    const marks = ['emphasis', 'strong', 'inlineCode']

    it.each([
      String.raw`\*a\*`,
      String.raw`\*a*`,
      String.raw`*a\*`,
      String.raw`\_a\_`,
      String.raw`\_a_`,
      String.raw`_a\_`,
      String.raw`\*\*a\*\*`,
      String.raw`\**a**`,
      String.raw`**a\**`,
      String.raw`\__a__`,
      String.raw`__a\__`,
      '\\`a\\`',
      '\\`a`',
      String.raw`\\\*a*`,
    ])('keeps %s as text', async (text) => {
      const editor = await typeText(text)
      expect(editor.ctx.get(editorViewCtx).state.doc.textContent).toBe(text)
      for (const mark of marks) expect(textWithMark(editor, mark)).toEqual([])
    })

    it.each([
      [String.raw`\\*a*`, 'emphasis', 'a'],
      [String.raw`*a\\*`, 'emphasis', String.raw`a\\`],
      [String.raw`\\_a_`, 'emphasis', 'a'],
      [String.raw`\\**a**`, 'strong', 'a'],
      ['\\\\`a`', 'inlineCode', 'a'],
      // An escaped delimiter is content of the mark around it.
      [String.raw`*a\*b*`, 'emphasis', String.raw`a\*b`],
      [String.raw`_a\_b_`, 'emphasis', String.raw`a\_b`],
      [String.raw`**a\**!b**`, 'strong', String.raw`a\**!b`],
      [String.raw`__a\__!b__`, 'strong', String.raw`a\__!b`],
      // An escaped delimiter can be the end of the content.
      [String.raw`*a\**`, 'emphasis', String.raw`a\*`],
      [String.raw`_a\__`, 'emphasis', String.raw`a\_`],
      [String.raw`**a\***`, 'strong', String.raw`a\*`],
      [String.raw`__a\___`, 'strong', String.raw`a\_`],
      // A backslash does not escape the closing backtick.
      ['`C:\\`', 'inlineCode', 'C:\\'],
      // An escaped delimiter does not stop a later mark.
      [String.raw`\*a* and *b*`, 'emphasis', 'b'],
      [String.raw`\_a_ and _b_`, 'emphasis', 'b'],
      [String.raw`\**a** and **b**`, 'strong', 'b'],
    ])('creates a mark from %s', async (text, mark, content) => {
      const editor = await typeText(text)
      expect(textWithMark(editor, mark)).toEqual([content])
    })
  })

  describe('backslash in inline code', () => {
    it.each([
      ['*`C:\\`*', 'emphasis', 'C:\\'],
      ['_`C:\\`_', 'emphasis', 'C:\\'],
      ['**`C:\\`**', 'strong', 'C:\\'],
      ['__`C:\\`__', 'strong', 'C:\\'],
      ['`C:\\`*a*', 'emphasis', 'a'],
      // The backslash outside the code is still an escape.
      ['*`C:\\`\\*', 'emphasis', undefined],
    ])('does not escape the delimiter in %s', async (text, mark, content) => {
      const editor = await typeText(text)
      expect(textWithMark(editor, 'inlineCode')).toEqual(['C:\\'])
      expect(textWithMark(editor, mark)).toEqual(content ? [content] : [])
    })
  })

  it('creates inline code around a backslash that has the code mark', async () => {
    const editor = await typeText('`a\\b')
    const view = editor.ctx.get(editorViewCtx)
    const code = inlineCodeSchema.type(editor.ctx).create()
    view.dispatch(view.state.tr.addMark(3, 4, code))

    const { from } = view.state.selection
    view.someProp('handleTextInput', (f) =>
      f(view, from, from, '`', () => view.state.tr.insertText('`'))
    )
    expect(textWithMark(editor, 'inlineCode')).toEqual(['a\\b'])
  })

  describe('createCodeBlockInputRule', () => {
    it.each(['c++', 'C#', 'objective-c', 'ts-node', 'f#', 'x86asm'])(
      'preserves language name %s',
      async (lang) => {
        const editor = await typeText(`\`\`\`${lang} `)
        const block = editor.ctx.get(editorViewCtx).state.doc.firstChild
        expect(block?.type.name).toBe('code_block')
        expect(block?.attrs.language).toBe(lang)
      }
    )
  })
})
