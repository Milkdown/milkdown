import '@testing-library/jest-dom/vitest'
import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorViewCtx,
} from '@milkdown/core'
import { TextSelection } from '@milkdown/prose/state'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { commonmark, liftFirstListItemCommand } from '..'

// Put the caret `offset` characters into the first text that starts with
// `text`, and run the command that the list item binds to Backspace.
async function backspace(markdown: string, text: string, offset = 0) {
  const editor = Editor.make()
  editor.config((ctx) => ctx.set(defaultValueCtx, markdown))
  editor.use(commonmark)
  await editor.create()

  const view = editor.ctx.get(editorViewCtx)
  let pos = -1
  view.state.doc.descendants((node, nodePos) => {
    if (pos < 0 && node.text?.startsWith(text)) pos = nodePos
  })
  view.dispatch(
    view.state.tr.setSelection(
      TextSelection.create(view.state.doc, pos + offset)
    )
  )

  const handled = editor.ctx.get(commandsCtx).call(liftFirstListItemCommand.key)
  return { handled, markdown: editor.action(getMarkdown()) }
}

describe('backspace at the start of a list item', () => {
  it('takes the first item out of the list', async () => {
    expect(await backspace('1. a\n2. b\n', 'a')).toEqual({
      handled: true,
      markdown: 'a\n\n1. b\n',
    })
  })

  it('takes a later item out of an ordered list', async () => {
    expect(await backspace('1. a\n2. b\n', 'b')).toEqual({
      handled: true,
      markdown: '1. a\n\nb\n',
    })
  })

  it('keeps the items on both sides of a lifted bullet', async () => {
    expect(await backspace('- a\n- b\n- c\n', 'b')).toEqual({
      handled: true,
      markdown: '- a\n\nb\n\n- c\n',
    })
  })

  it('lifts a later nested item by one level', async () => {
    expect(await backspace('- a\n  - b\n  - c\n- d\n', 'c')).toEqual({
      handled: true,
      markdown: '- a\n  - b\n- c\n- d\n',
    })
  })

  it('joins a later paragraph within the same item', async () => {
    expect(await backspace('1. a\n\n   b\n', 'b')).toEqual({
      handled: true,
      markdown: '1. ab\n',
    })
  })

  it('leaves a caret that is not at the start alone', async () => {
    expect(await backspace('1. a\n2. b\n', 'a', 1)).toEqual({
      handled: false,
      markdown: '1. a\n2. b\n',
    })
  })

  describe('when the first item holds a nested list', () => {
    it('lifts the item at the start of the document', async () => {
      expect(await backspace('1. a\n   - nested\n2. b\n', 'a')).toEqual({
        handled: true,
        markdown: 'a\n\n- nested\n\n1. b\n',
      })
    })

    it('lifts the item after a paragraph', async () => {
      expect(await backspace('para\n\n1. a\n   - nested\n2. b\n', 'a')).toEqual(
        {
          handled: true,
          markdown: 'para\n\na\n\n- nested\n\n1. b\n',
        }
      )
    })

    it('lifts the item in a blockquote', async () => {
      expect(await backspace('> 1. a\n>    - nested\n', 'a')).toEqual({
        handled: true,
        markdown: '> a\n>\n> - nested\n',
      })
    })

    it('lifts the item of a nested list to the outer list', async () => {
      expect(await backspace('- x\n  - a\n    - deep\n  - b\n', 'a')).toEqual({
        handled: true,
        markdown: '- x\n- a\n  - deep\n  - b\n',
      })
    })
  })
})
