import type { Editor } from '@milkdown/core'

import { commandsCtx, editorViewCtx } from '@milkdown/core'
import { TextSelection } from '@milkdown/prose/state'
import { callCommand, getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { updateLinkCommand } from '..'
import { withEditor } from './test-utils'

function select(editor: Editor, from: number, to = from) {
  const view = editor.ctx.get(editorViewCtx)
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))
  )
}

function update(editor: Editor, payload: { href?: string; title?: string }) {
  return editor.action(callCommand(updateLinkCommand.key, payload))
}

describe('updateLinkCommand', () => {
  it('updates all parts of a link with a bold part', async () => {
    await withEditor('[foo **bar**](a)', (editor) => {
      select(editor, 2)
      expect(update(editor, { href: 'b' })).toBe(true)
      expect(editor.action(getMarkdown())).toBe('[foo **bar**](b)\n')
    })
  })

  it('updates the link when the caret is right after it', async () => {
    await withEditor('x [foo](a) y', (editor) => {
      select(editor, 6)
      expect(update(editor, { href: 'b' })).toBe(true)
      expect(editor.action(getMarkdown())).toBe('x [foo](b) y\n')
    })
  })

  it('updates only the link at the caret', async () => {
    await withEditor('[foo](a)[bar](c)', (editor) => {
      select(editor, 6)
      expect(update(editor, { href: 'b' })).toBe(true)
      expect(editor.action(getMarkdown())).toBe('[foo](a)[bar](b)\n')
    })
  })

  it('keeps the title when only the href changes', async () => {
    await withEditor('[foo](a "t")', (editor) => {
      select(editor, 2)
      expect(update(editor, { href: 'b' })).toBe(true)
      expect(editor.action(getMarkdown())).toBe('[foo](b "t")\n')
    })
  })

  it('returns false and changes nothing outside a link', async () => {
    await withEditor('x [foo](a) y', (editor) => {
      select(editor, 1)
      expect(update(editor, { href: 'b' })).toBe(false)
      expect(editor.action(getMarkdown())).toBe('x [foo](a) y\n')
    })
  })

  it('can run without dispatch when a link is at the selection', async () => {
    await withEditor('[foo](a)', (editor) => {
      select(editor, 2)
      const { state } = editor.ctx.get(editorViewCtx)
      const command = editor.ctx.get(commandsCtx).get(updateLinkCommand.key)({
        href: 'b',
      })
      expect(command(state)).toBe(true)
      expect(editor.action(getMarkdown())).toBe('[foo](a)\n')
    })
  })
})
