import '@testing-library/jest-dom/vitest'
import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorViewCtx,
  rootCtx,
  serializerCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { TextSelection } from '@milkdown/prose/state'
import { afterEach, expect, it } from 'vitest'

import { gfm } from '..'
import { addRowBeforeCommand } from '../node/table'

const editors: Editor[] = []

afterEach(async () => {
  while (editors.length) await editors.pop()!.destroy()
  document.body.innerHTML = ''
})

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
  editors.push(editor)
  return editor
}

function putCaretIn(editor: Editor, text: string) {
  const view = editor.ctx.get(editorViewCtx)
  let pos = -1
  view.state.doc.descendants((node, nodePos) => {
    if (pos < 0 && node.isText && node.text === text) pos = nodePos
  })
  expect(pos).toBeGreaterThan(-1)
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
  )
}

const markdownOf = (editor: Editor) =>
  editor.ctx.get(serializerCtx)(editor.ctx.get(editorViewCtx).state.doc)

const markdown = '| a |\n| - |\n| b |\n'

it('does not add a row before the header row', async () => {
  const editor = await createEditor(markdown)
  putCaretIn(editor, 'a')

  const result = editor.ctx.get(commandsCtx).call(addRowBeforeCommand.key)

  expect(result).toBe(false)
  expect(markdownOf(editor)).toBe(markdown)
})

it('returns false without dispatch in the header row', async () => {
  const editor = await createEditor(markdown)
  putCaretIn(editor, 'a')
  const view = editor.ctx.get(editorViewCtx)
  const command = editor.ctx.get(commandsCtx).get(addRowBeforeCommand.key)

  expect(command()(view.state)).toBe(false)
})

it('adds a row before a body row', async () => {
  const editor = await createEditor(markdown)
  putCaretIn(editor, 'b')
  const view = editor.ctx.get(editorViewCtx)
  const command = editor.ctx.get(commandsCtx).get(addRowBeforeCommand.key)

  expect(command()(view.state)).toBe(true)
  expect(editor.ctx.get(commandsCtx).call(addRowBeforeCommand.key)).toBe(true)
  expect(markdownOf(editor)).toBe('| a |\n| - |\n|   |\n| b |\n')
})
