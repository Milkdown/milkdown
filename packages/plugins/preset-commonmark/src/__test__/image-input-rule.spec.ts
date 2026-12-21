import type { MilkdownPlugin } from '@milkdown/ctx'

import { Editor, editorViewCtx, remarkCtx } from '@milkdown/core'
import { $nodeSchema, getMarkdown } from '@milkdown/utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { commonmark, inlineCodeSchema, insertImageInputRule } from '..'

const inlineBoxSchema = $nodeSchema('inline_box', () => ({
  inline: true,
  group: 'inline',
  content: 'inline*',
  toDOM: () => ['span', 0],
  parseMarkdown: {
    match: () => false,
    runner: () => {},
  },
  toMarkdown: {
    match: () => false,
    runner: () => {},
  },
}))

describe('insertImageInputRule', () => {
  const editors: Editor[] = []

  async function createEditor(...extra: (MilkdownPlugin | MilkdownPlugin[])[]) {
    const editor = Editor.make()
    editor.use(commonmark)
    editor.use(insertImageInputRule)
    for (const plugin of extra) editor.use(plugin)
    editors.push(editor)
    await editor.create()
    return editor
  }

  afterEach(async () => {
    await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
  })

  function typeInto(editor: Editor, text: string) {
    const view = editor.ctx.get(editorViewCtx)
    const prefix = text.slice(0, -1)
    const last = text.slice(-1)
    if (prefix) view.dispatch(view.state.tr.insertText(prefix))
    const { from } = view.state.selection
    const handled = view.someProp('handleTextInput', (f) =>
      f(view, from, from, last, () => view.state.tr.insertText(last))
    )
    if (!handled) view.dispatch(view.state.tr.insertText(last))
  }

  async function typeText(text: string) {
    const editor = await createEditor()
    typeInto(editor, text)
    return editor
  }

  it('inserts a basic image with optional title', async () => {
    const editor = await typeText('![alt](https://example.com/a.png "hello")')
    const view = editor.ctx.get(editorViewCtx)

    const image = view.state.doc.firstChild?.firstChild
    expect(image?.type.name).toBe('image')
    expect(image?.attrs).toEqual({
      src: 'https://example.com/a.png',
      alt: 'alt',
      title: 'hello',
    })
  })

  it('inserts an image with empty alt text', async () => {
    const editor = await typeText('![](https://example.com/a.png)')
    const view = editor.ctx.get(editorViewCtx)

    const image = view.state.doc.firstChild?.firstChild
    expect(image?.type.name).toBe('image')
    expect(image?.attrs).toEqual({
      src: 'https://example.com/a.png',
      alt: '',
      title: '',
    })
  })

  it('supports balanced parentheses in image URLs', async () => {
    const editor = await typeText(
      '![wiki](https://en.wikipedia.org/wiki/Markdown_(markup_language))'
    )
    const view = editor.ctx.get(editorViewCtx)

    const image = view.state.doc.firstChild?.firstChild
    expect(image?.type.name).toBe('image')
    expect(image?.attrs).toEqual({
      src: 'https://en.wikipedia.org/wiki/Markdown_(markup_language)',
      alt: 'wiki',
      title: '',
    })
    expect(view.state.doc.firstChild?.childCount).toBe(1)
    expect(editor.action(getMarkdown())).toBe(
      '![wiki](https://en.wikipedia.org/wiki/Markdown_\\(markup_language\\))\n'
    )
  })

  it('supports angle-bracket destinations with spaces or parentheses', async () => {
    const spaced = await typeText(
      '![pic](<https://example.com/my image.png> "caption")'
    )
    const spacedImg =
      spaced.ctx.get(editorViewCtx).state.doc.firstChild?.firstChild
    expect(spacedImg?.type.name).toBe('image')
    expect(spacedImg?.attrs).toEqual({
      src: 'https://example.com/my image.png',
      alt: 'pic',
      title: 'caption',
    })

    const paren = await typeText('![pic](<https://example.com/a)b.png>)')
    const parenImg =
      paren.ctx.get(editorViewCtx).state.doc.firstChild?.firstChild
    expect(parenImg?.type.name).toBe('image')
    expect(parenImg?.attrs).toEqual({
      src: 'https://example.com/a)b.png',
      alt: 'pic',
      title: '',
    })
  })

  it('does not trigger on unbalanced parentheses', async () => {
    const editor = await typeText('![wiki](https://example.com/foo_(bar)')
    const view = editor.ctx.get(editorViewCtx)

    const first = view.state.doc.firstChild?.firstChild
    expect(first?.type.name).not.toBe('image')
  })

  it('rejects a match that starts inside inline code while allowing earlier code spans', async () => {
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)
    const codeMark = inlineCodeSchema.type(editor.ctx).create()

    view.dispatch(
      view.state.tr.replaceWith(
        1,
        1,
        view.state.schema.text('![alt]', [codeMark])
      )
    )
    typeInto(editor, '(https://example.com/a.png)')

    const para = view.state.doc.firstChild!
    expect(para.firstChild?.marks.some((m) => m.type.spec.code)).toBe(true)
    expect(para.childCount).toBe(2)

    const second = await createEditor()
    const secondView = second.ctx.get(editorViewCtx)
    const secondCode = inlineCodeSchema.type(second.ctx).create()
    secondView.dispatch(
      secondView.state.tr.replaceWith(
        1,
        1,
        secondView.state.schema.text('tag', [secondCode])
      )
    )
    typeInto(second, ' ![alt](https://example.com/a.png)')

    const secondPara = secondView.state.doc.firstChild!
    expect(secondPara.lastChild?.type.name).toBe('image')
    expect(secondPara.lastChild?.attrs.src).toBe('https://example.com/a.png')
  })

  it('replaces the exact text range after a non-leaf inline node', async () => {
    const editor = await createEditor(inlineBoxSchema)
    const view = editor.ctx.get(editorViewCtx)
    const { schema } = view.state
    const box = inlineBoxSchema
      .type(editor.ctx)
      .create(null, schema.text('Ctrl'))

    view.dispatch(view.state.tr.replaceWith(1, 1, box))
    typeInto(editor, ' ![a](https://example.com/a.png)')

    const para = view.state.doc.firstChild!
    expect(para.child(0).type.name).toBe('inline_box')
    expect(para.child(0).textContent).toBe('Ctrl')
    expect(para.child(1).text).toBe(' ')
    expect(para.child(2).type.name).toBe('image')
    expect(para.child(2).attrs).toEqual({
      src: 'https://example.com/a.png',
      alt: 'a',
      title: '',
    })
  })

  it('supports empty destinations and literal quotes in bare URLs', async () => {
    const empty = await typeText('![alt]()')
    expect(
      empty.ctx.get(editorViewCtx).state.doc.firstChild?.firstChild?.attrs
    ).toEqual({
      src: '',
      alt: 'alt',
      title: '',
    })

    const emptyAngle = await typeText('![alt](<>)')
    expect(
      emptyAngle.ctx.get(editorViewCtx).state.doc.firstChild?.firstChild?.attrs
    ).toEqual({
      src: '',
      alt: 'alt',
      title: '',
    })

    const quoted = await typeText('![a](http://x/a"b)')
    expect(
      quoted.ctx.get(editorViewCtx).state.doc.firstChild?.firstChild?.attrs
    ).toEqual({
      src: 'http://x/a"b',
      alt: 'a',
      title: '',
    })
  })

  it('unescapes ASCII punctuation consistently and rejects invalid title quotes', async () => {
    const escaped = await typeText(
      '![a\\!b](<https://example.com/a\\(b\\).png> "t\\!1")'
    )
    expect(
      escaped.ctx.get(editorViewCtx).state.doc.firstChild?.firstChild?.attrs
    ).toEqual({
      src: 'https://example.com/a(b).png',
      alt: 'a!b',
      title: 't!1',
    })

    const bareEscaped = await typeText(
      '![a](https://example.com/a\\*b.png "hi\\!")'
    )
    expect(
      bareEscaped.ctx.get(editorViewCtx).state.doc.firstChild?.firstChild?.attrs
    ).toEqual({
      src: 'https://example.com/a*b.png',
      alt: 'a',
      title: 'hi!',
    })

    const escapedCloseQuote = await typeText(
      '![a](https://example.com/a.png "foo\\")'
    )
    expect(
      escapedCloseQuote.ctx.get(editorViewCtx).state.doc.firstChild?.firstChild
        ?.type.name
    ).not.toBe('image')

    const noSpace = await typeText('![a](<https://example.com/a.png>"title")')
    expect(
      noSpace.ctx.get(editorViewCtx).state.doc.firstChild?.firstChild?.type.name
    ).not.toBe('image')
  })

  it('supports CommonMark title delimiters, entities, formatted alt, and escaped markers', async () => {
    const singleQuote = await typeText(
      "![alt](https://example.com/a.png 'single')"
    )
    expect(
      singleQuote.ctx.get(editorViewCtx).state.doc.firstChild?.firstChild?.attrs
    ).toEqual({
      src: 'https://example.com/a.png',
      alt: 'alt',
      title: 'single',
    })

    const parenTitle = await typeText(
      '![alt](https://example.com/a.png (paren))'
    )
    expect(
      parenTitle.ctx.get(editorViewCtx).state.doc.firstChild?.firstChild?.attrs
    ).toEqual({
      src: 'https://example.com/a.png',
      alt: 'alt',
      title: 'paren',
    })

    const entitiesAndFormat = await typeText(
      '![*a* &amp; b](https://example.com/a.png "x &amp; y")'
    )
    expect(
      entitiesAndFormat.ctx.get(editorViewCtx).state.doc.firstChild?.firstChild
        ?.attrs
    ).toEqual({
      src: 'https://example.com/a.png',
      alt: 'a & b',
      title: 'x & y',
    })

    const escapedBang = await typeText('\\![alt](https://example.com/a.png)')
    expect(
      escapedBang.ctx.get(editorViewCtx).state.doc.firstChild?.firstChild?.type
        .name
    ).not.toBe('image')
  })

  it('limits the number of parsed candidates', async () => {
    const editor = await createEditor()
    const parse = vi.spyOn(editor.ctx.get(remarkCtx), 'parse')

    typeInto(editor, '!['.repeat(1000) + '](x y)')

    expect(parse.mock.calls.length).toBe(10)
    const view = editor.ctx.get(editorViewCtx)
    expect(view.state.doc.firstChild?.firstChild?.type.name).not.toBe('image')
  })

  it('still finds an image after many unrelated `![` markers', async () => {
    const editor = await typeText(
      '![ '.repeat(50) + '![a](https://example.com/a.png)'
    )
    const view = editor.ctx.get(editorViewCtx)

    const image = view.state.doc.firstChild?.lastChild
    expect(image?.type.name).toBe('image')
    expect(image?.attrs.src).toBe('https://example.com/a.png')
  })

  it('does not throw on multi-character text input ending with )', async () => {
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)
    const { from } = view.state.selection

    expect(() => {
      const handled = view.someProp('handleTextInput', (f) =>
        f(view, from, from, 'ok)', () => view.state.tr.insertText('ok)'))
      )
      if (!handled) view.dispatch(view.state.tr.insertText('ok)'))
    }).not.toThrow()
    expect(view.state.doc.textContent).toBe('ok)')
  })
})
