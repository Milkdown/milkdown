import { Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { afterEach, describe, expect, it } from 'vitest'

import { gfm } from '..'

describe('wrapInTaskListInputRule', () => {
  const editors: Editor[] = []

  async function createEditor() {
    const editor = Editor.make()
    editor.use(commonmark)
    editor.use(gfm)
    editors.push(editor)
    await editor.create()
    return editor
  }

  afterEach(async () => {
    await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
  })

  async function typeInListItem(marker: string) {
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)
    // First create a bullet list item via `- `
    view.dispatch(view.state.tr.insertText('-'))
    let from = view.state.selection.from
    view.someProp('handleTextInput', (f) =>
      f(view, from, from, ' ', () => view.state.tr.insertText(' '))
    )
    // Then type the task marker + space
    view.dispatch(view.state.tr.insertText(marker))
    from = view.state.selection.from
    const handled = view.someProp('handleTextInput', (f) =>
      f(view, from, from, ' ', () => view.state.tr.insertText(' '))
    )
    if (!handled) view.dispatch(view.state.tr.insertText(' '))
    return view.state.doc
  }

  it.each([
    ['[ ]', false],
    ['[x]', true],
    ['[X]', true],
  ])('parses %s as checked=%s', async (marker, expected) => {
    const doc = await typeInListItem(marker)
    const listItem = doc.firstChild?.firstChild
    expect(listItem?.type.name).toBe('list_item')
    expect(listItem?.attrs.checked).toBe(expected)
  })
})
