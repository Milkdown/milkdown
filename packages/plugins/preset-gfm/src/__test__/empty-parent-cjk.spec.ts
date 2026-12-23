import '@testing-library/jest-dom/vitest'
import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  serializerCtx,
} from '@milkdown/core'
import {
  commonmark,
  remarkCjkFriendlyPlugin,
} from '@milkdown/preset-commonmark'
import { expect, it } from 'vitest'

import { gfm } from '..'

// The serializer closes each of these nodes with nothing in it.
it.each([
  ['an empty body cell', '| a | b |\n| - | - |\n|   | c |\n'],
  ['an empty header cell', '|   | b |\n| - | - |\n| a | c |\n'],
  ['an empty heading', '#\n\ntext\n'],
])('serializes %s with remarkCjkFriendlyPlugin', async (_, markdown) => {
  const editor = Editor.make()
    .config((ctx) => ctx.set(defaultValueCtx, markdown))
    .use(commonmark)
    .use(gfm)
    .use(remarkCjkFriendlyPlugin)
  await editor.create()

  try {
    const doc = editor.ctx.get(editorViewCtx).state.doc
    expect(editor.ctx.get(serializerCtx)(doc)).toBe(markdown)
  } finally {
    await editor.destroy()
  }
})
