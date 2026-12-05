import '@testing-library/jest-dom/vitest'
import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { TextSelection } from '@milkdown/prose/state'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { commonmark } from '..'

async function createEditor(markdown: string) {
  const editor = Editor.make()
  editor.config((ctx) => ctx.set(defaultValueCtx, markdown))
  editor.use(commonmark)
  await editor.create()
  return editor
}

// Put the caret at `pos` and insert text there, with the marks that typed text
// gets at that position.
function typeAt(editor: Editor, pos: number, text: string) {
  const view = editor.ctx.get(editorViewCtx)
  const { state } = view
  view.dispatch(
    state.tr.setSelection(TextSelection.create(state.doc, pos)).insertText(text)
  )
  return editor.action(getMarkdown())
}

describe('typing at the boundary of a link', () => {
  it('keeps text typed after a link outside it', async () => {
    // <p>before <a>link</a>| after</p>
    const editor = await createEditor('before [link](https://a.b) after')
    expect(typeAt(editor, 12, 'X')).toBe('before [link](https://a.b)X after\n')
  })

  it('keeps text typed after a link that ends a block outside it', async () => {
    // <p><a>link</a>|</p>
    const editor = await createEditor('[link](https://a.b)')
    expect(typeAt(editor, 5, 'X')).toBe('[link](https://a.b)X\n')
  })

  it('keeps text typed before a link outside it', async () => {
    // <p>|<a>link</a></p>
    const editor = await createEditor('[link](https://a.b)')
    expect(typeAt(editor, 1, 'X')).toBe('X[link](https://a.b)\n')
  })

  it('keeps text typed inside a link in it', async () => {
    // <p><a>li|nk</a></p>
    const editor = await createEditor('[link](https://a.b)')
    expect(typeAt(editor, 3, 'X')).toBe('[liXnk](https://a.b)\n')
  })
})
