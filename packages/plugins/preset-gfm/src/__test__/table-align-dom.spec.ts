import '@testing-library/jest-dom/vitest'
import { defaultValueCtx, Editor, editorViewCtx, rootCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { expect, it } from 'vitest'

import { gfm } from '..'

async function createEditor(markdown: string) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const editor = Editor.make()
  editor.config((ctx) => {
    ctx.set(rootCtx, root)
    ctx.set(defaultValueCtx, markdown)
  })
  editor.use(commonmark)
  editor.use(gfm)
  await editor.create()
  return editor
}

const cells = (editor: Editor) =>
  Array.from(
    editor.ctx.get(editorViewCtx).dom.querySelectorAll<HTMLElement>('th, td')
  )

it('writes no inline style for a column without an alignment', async () => {
  const editor = await createEditor('| a | b |\n| - | - |\n| c | d |\n')

  expect(cells(editor)).toHaveLength(4)
  for (const cell of cells(editor)) expect(cell).not.toHaveAttribute('style')
})

it('writes the alignment of a column as an inline style', async () => {
  const editor = await createEditor(
    '| a | b | c |\n| :- | :-: | -: |\n| d | e | f |\n'
  )

  expect(cells(editor).map((cell) => cell.style.textAlign)).toEqual([
    'left',
    'center',
    'right',
    'left',
    'center',
    'right',
  ])
})
