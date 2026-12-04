import type { Editor } from '@milkdown/core'

import { commandsCtx, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { TextSelection } from '@milkdown/prose/state'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { gfm, taskCheckboxPlugin, toggleTaskCheckedCommand } from '..'
import { withEditor } from './test-utils'

const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)
const markdownOf = (editor: Editor) => editor.action(getMarkdown())
const checkboxes = (editor: Editor) =>
  Array.from(
    viewOf(editor).dom.querySelectorAll<HTMLInputElement>(
      'input.milkdown-task-checkbox'
    )
  )

const withCheckboxes = <T>(markdown: string, fn: (editor: Editor) => T) =>
  withEditor(markdown, fn, commonmark, gfm, taskCheckboxPlugin)

// Put the caret at the start of the text `text`.
function caretAt(editor: Editor, text: string) {
  const view = viewOf(editor)
  let found = -1
  view.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text?.includes(text)) found = pos
  })
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, found))
  )
}

describe('toggleTaskCheckedCommand', () => {
  it('should toggle the task around the selection', () =>
    withEditor('- [ ] a\n- [x] b\n', (editor) => {
      const commands = editor.ctx.get(commandsCtx)
      caretAt(editor, 'a')
      expect(commands.call(toggleTaskCheckedCommand.key)).toBe(true)
      caretAt(editor, 'b')
      expect(commands.call(toggleTaskCheckedCommand.key)).toBe(true)
      expect(markdownOf(editor)).toBe('- [x] a\n- [ ] b\n')
    }))

  it('should toggle the task at a position', () =>
    withEditor('- [ ] a\n- [ ] b\n', (editor) => {
      const view = viewOf(editor)
      let second = -1
      view.state.doc.descendants((node, pos) => {
        if (node.type.name === 'list_item') second = pos
      })
      const commands = editor.ctx.get(commandsCtx)
      expect(commands.call(toggleTaskCheckedCommand.key, second)).toBe(true)
      expect(markdownOf(editor)).toBe('- [ ] a\n- [x] b\n')
    }))

  it('should not apply to a list item that is no task', () =>
    withEditor('- a\n\ntext\n', (editor) => {
      const commands = editor.ctx.get(commandsCtx)
      caretAt(editor, 'a')
      expect(commands.call(toggleTaskCheckedCommand.key)).toBe(false)
      expect(commands.call(toggleTaskCheckedCommand.key, 999)).toBe(false)
      expect(markdownOf(editor)).toBe('- a\n\ntext\n')
    }))
})

describe('taskCheckboxPlugin', () => {
  it('should draw a checkbox for every task and for nothing else', () =>
    withCheckboxes('- [ ] a\n- [x] b\n- c\n\n1. [x] d\n', (editor) => {
      const inputs = checkboxes(editor)
      expect(inputs.map((input) => input.checked)).toEqual([false, true, true])
      // The checkbox is in the list item, before its content.
      expect(inputs[0]!.parentElement?.tagName).toBe('LI')
      expect(inputs[0]!.nextElementSibling?.tagName).toBe('P')
    }))

  it('should not be in the gfm preset', () =>
    withEditor('- [ ] a\n', (editor) => {
      expect(checkboxes(editor)).toHaveLength(0)
    }))

  it('should toggle the task on a click and keep the selection', () =>
    withCheckboxes('- [ ] a\n- [ ] b\n', (editor) => {
      caretAt(editor, 'a')
      const before = viewOf(editor).state.selection

      checkboxes(editor)[1]!.click()

      expect(markdownOf(editor)).toBe('- [ ] a\n- [x] b\n')
      expect(checkboxes(editor).map((input) => input.checked)).toEqual([
        false,
        true,
      ])
      expect(viewOf(editor).state.selection.eq(before)).toBe(true)

      checkboxes(editor)[1]!.click()
      expect(markdownOf(editor)).toBe('- [ ] a\n- [ ] b\n')
    }))

  it('should name a checkbox after the text of its task', () =>
    withCheckboxes('- [ ] a\n\n  more\n- [ ] b\n', (editor) => {
      const labels = () =>
        checkboxes(editor).map((input) => input.getAttribute('aria-label'))
      expect(labels()).toEqual(['a', 'b'])

      // The name follows the text.
      const view = viewOf(editor)
      caretAt(editor, 'b')
      view.dispatch(view.state.tr.insertText('new '))
      expect(labels()).toEqual(['a', 'new b'])

      // A task with no text has no name.
      const { from } = view.state.selection
      view.dispatch(view.state.tr.delete(from - 4, from + 1))
      expect(labels()).toEqual(['a', null])
    }))

  it('should keep the focus on a checkbox that is toggled with the keyboard', () =>
    withCheckboxes('- [ ] a\n- [ ] b\n', (editor) => {
      const input = checkboxes(editor)[1]!
      input.focus()
      expect(document.activeElement).toBe(input)

      // The click that the space key makes.
      input.click()

      expect(checkboxes(editor)[1]).toBe(input)
      expect(input.checked).toBe(true)
      expect(document.activeElement).toBe(input)
    }))

  it('should keep the focus on a checkbox when the text of its task changes', () =>
    withCheckboxes('- [ ] a\n- [ ] b\n', (editor) => {
      const view = viewOf(editor)
      const input = checkboxes(editor)[1]!
      input.focus()

      let pos = -1
      view.state.doc.descendants((node, at) => {
        if (node.isText && node.text === 'b') pos = at
      })
      view.dispatch(view.state.tr.insertText('new ', pos))

      expect(checkboxes(editor)[1]).toBe(input)
      expect(input.getAttribute('aria-label')).toBe('new b')
      expect(document.activeElement).toBe(input)
    }))

  it('should show the document when the host does not apply the toggle', () =>
    withCheckboxes('- [ ] a\n', (editor) => {
      const view = viewOf(editor)
      view.setProps({ dispatchTransaction: () => {} })

      const [input] = checkboxes(editor)
      input!.click()

      expect(input!.checked).toBe(false)
      expect(markdownOf(editor)).toBe('- [ ] a\n')
    }))

  it('should show the document when the dispatch of the host throws', () =>
    withCheckboxes('- [ ] a\n', (editor) => {
      const view = viewOf(editor)
      view.setProps({
        dispatchTransaction: () => {
          throw new Error('refused')
        },
      })
      // The error of a listener goes to the window.
      const errors: unknown[] = []
      const onError = (event: ErrorEvent) => {
        errors.push(event.error)
        event.preventDefault()
      }
      window.addEventListener('error', onError)

      const [input] = checkboxes(editor)
      try {
        input!.click()
      } finally {
        window.removeEventListener('error', onError)
      }

      expect(errors).toHaveLength(1)
      expect(input!.checked).toBe(false)
    }))

  it('should not focus a checkbox that is clicked with the mouse', () =>
    withCheckboxes('- [ ] a\n', (editor) => {
      checkboxes(editor)[0]!.click()

      const [next] = checkboxes(editor)
      expect(next!.checked).toBe(true)
      expect(document.activeElement).not.toBe(next)
    }))

  it('should follow a task that was made or removed', () =>
    withCheckboxes('- a\n', (editor) => {
      const view = viewOf(editor)
      view.dispatch(view.state.tr.setNodeAttribute(1, 'checked', true))
      expect(checkboxes(editor).map((input) => input.checked)).toEqual([true])

      view.dispatch(view.state.tr.setNodeAttribute(1, 'checked', null))
      expect(checkboxes(editor)).toHaveLength(0)
    }))

  it('should not toggle in a readonly editor', () =>
    withCheckboxes('- [ ] a\n', (editor) => {
      const view = viewOf(editor)
      // The checkbox does not need a transaction to follow the view.
      view.setProps({ dispatchTransaction: () => {} })
      view.setProps({ editable: () => false })

      const [input] = checkboxes(editor)
      expect(input!.disabled).toBe(true)
      input!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      expect(input!.checked).toBe(false)
      expect(markdownOf(editor)).toBe('- [ ] a\n')

      view.setProps({ editable: () => true })
      expect(checkboxes(editor)[0]!.disabled).toBe(false)
    }))
})
