import type { CmdKey, Editor } from '@milkdown/core'

import { commandsCtx, editorViewCtx } from '@milkdown/core'
import {
  toggleBulletListCommand,
  toggleOrderedListCommand,
} from '@milkdown/preset-commonmark'
import { TextSelection } from '@milkdown/prose/state'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { getGfmFormat, toggleTaskListCommand } from '..'
import { withEditor } from './test-utils'

// Select from the start of the text `from` to the end of the text `to`.
function select(editor: Editor, from: string, to = from) {
  const view = editor.ctx.get(editorViewCtx)
  const find = (text: string) => {
    let found = -1
    view.state.doc.descendants((node, pos) => {
      const index = node.isText ? (node.text ?? '').indexOf(text) : -1
      if (found < 0 && index >= 0) found = pos + index
    })
    if (found < 0) throw new Error(`Text not found: ${text}`)
    return found
  }
  view.dispatch(
    view.state.tr.setSelection(
      TextSelection.create(view.state.doc, find(from), find(to) + to.length)
    )
  )
}

const call = (editor: Editor, key: CmdKey<unknown>) =>
  editor.ctx.get(commandsCtx).call(key)
const markdownOf = (editor: Editor) => editor.action(getMarkdown())
const formatOf = (editor: Editor) => editor.action(getGfmFormat)

describe('getGfmFormat', () => {
  it('should add the strikethrough mark to the commonmark format', () =>
    withEditor('plain ~~gone~~ **bold**\n', (editor) => {
      select(editor, 'gone')
      expect(formatOf(editor)).toMatchObject({
        strikethrough: true,
        strong: false,
        block: 'paragraph',
      })
      select(editor, 'bold')
      expect(formatOf(editor)).toMatchObject({
        strikethrough: false,
        strong: true,
      })
    }))

  it('should tell a task list from the other lists', () =>
    withEditor('- a\n\n1. b\n\n* [ ] c\n\n1. [x] d\n', (editor) => {
      select(editor, 'a')
      expect(formatOf(editor).list).toBe('bullet')
      select(editor, 'b')
      expect(formatOf(editor).list).toBe('ordered')
      select(editor, 'c')
      expect(formatOf(editor).list).toBe('task')
      select(editor, 'd')
      expect(formatOf(editor).list).toBe('task')
    }))
})

describe('toggleTaskListCommand', () => {
  it('should wrap blocks in a task list and lift them out again', () =>
    withEditor('a\n\nb\n', (editor) => {
      select(editor, 'a', 'b')
      expect(call(editor, toggleTaskListCommand.key)).toBe(true)
      expect(markdownOf(editor)).toBe('* [ ] a\n* [ ] b\n')
      expect(formatOf(editor).list).toBe('task')

      call(editor, toggleTaskListCommand.key)
      expect(markdownOf(editor)).toBe('a\n\nb\n')
    }))

  it('should turn the selected items into tasks and keep their list', () =>
    withEditor('1. a\n2. b\n3. c\n', (editor) => {
      select(editor, 'b')
      call(editor, toggleTaskListCommand.key)
      expect(markdownOf(editor)).toBe('1. a\n2. [ ] b\n3. c\n')
    }))

  it('should keep a task checked', () =>
    withEditor('- [x] a\n- b\n', (editor) => {
      select(editor, 'a', 'b')
      call(editor, toggleTaskListCommand.key)
      expect(markdownOf(editor)).toBe('- [x] a\n- [ ] b\n')
    }))
})

describe('the list commands of commonmark, on tasks', () => {
  it('should turn tasks into plain bullet items', () =>
    withEditor('- [x] a\n- [ ] b\n', (editor) => {
      select(editor, 'a', 'b')
      call(editor, toggleBulletListCommand.key)
      expect(markdownOf(editor)).toBe('- a\n- b\n')
      expect(formatOf(editor).list).toBe('bullet')
    }))

  it('should turn a task list into a plain ordered list', () =>
    withEditor('- [x] a\n- [ ] b\n', (editor) => {
      select(editor, 'a')
      call(editor, toggleOrderedListCommand.key)
      expect(markdownOf(editor)).toBe('1. a\n2. b\n')
    }))
})
