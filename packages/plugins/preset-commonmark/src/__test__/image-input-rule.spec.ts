import { Editor, editorViewCtx } from '@milkdown/core'
import { getMarkdown } from '@milkdown/utils'
import { afterEach, describe, expect, it } from 'vitest'

import { commonmark, insertImageInputRule } from '..'

describe('insertImageInputRule', () => {
  const editors: Editor[] = []

  async function createEditor() {
    const editor = Editor.make()
    editor.use(commonmark)
    editor.use(insertImageInputRule)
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
    const prefix = text.slice(0, -1)
    const last = text.slice(-1)
    if (prefix) view.dispatch(view.state.tr.insertText(prefix))
    const { from } = view.state.selection
    const handled = view.someProp('handleTextInput', (f) =>
      f(view, from, from, last, () => view.state.tr.insertText(last))
    )
    if (!handled) view.dispatch(view.state.tr.insertText(last))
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

  it('supports angle-bracket destinations with spaces', async () => {
    const editor = await typeText(
      '![pic](<https://example.com/my image.png> "caption")'
    )
    const view = editor.ctx.get(editorViewCtx)

    const image = view.state.doc.firstChild?.firstChild
    expect(image?.type.name).toBe('image')
    expect(image?.attrs).toEqual({
      src: 'https://example.com/my image.png',
      alt: 'pic',
      title: 'caption',
    })
  })

  it('does not trigger on unbalanced parentheses', async () => {
    const editor = await typeText('![wiki](https://example.com/foo_(bar)')
    const view = editor.ctx.get(editorViewCtx)

    const first = view.state.doc.firstChild?.firstChild
    expect(first?.type.name).not.toBe('image')
  })
})
