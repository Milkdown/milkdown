import type { Transaction } from '@milkdown/prose/state'

import {
  defaultValueCtx,
  Editor,
  editorHistoryCtx,
  editorViewCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { undoDepth } from '@milkdown/prose/history'
import { callCommand } from '@milkdown/utils'
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest'

import { history, redoCommand, undoCommand } from '..'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

async function setup(plugins = history) {
  const editor = Editor.make()
    .config((ctx) => ctx.set(defaultValueCtx, 'A'))
    .use(commonmark)
    .use(plugins)
  await editor.create()
  onTestFinished(async () => {
    await editor.destroy()
  })
  const view = editor.ctx.get(editorViewCtx)
  /// Type at the end of the text.
  const type = (text: string, prepare = (tr: Transaction) => tr) =>
    view.dispatch(
      prepare(view.state.tr.insertText(text, view.state.doc.content.size - 1))
    )
  const run = (key: typeof undoCommand.key) => editor.action(callCommand(key))
  return {
    editor,
    view,
    type,
    undo: () => run(undoCommand.key),
    redo: () => run(redoCommand.key),
    text: () => view.state.doc.textContent,
    current: () => editor.ctx.get(editorHistoryCtx),
  }
}

it('gives its history, and the commands use the one that is in effect', async () => {
  const { editor, type, undo, redo, text, current } = await setup()
  const own = current()!
  expect(own.plugins).toHaveLength(1)
  type('B')
  expect(undo()).toBe(true)
  expect(text()).toBe('A')
  expect(undo()).toBe(false)
  expect(redo()).toBe(true)
  expect(text()).toBe('AB')

  const other = { ...own, undo: vi.fn(() => true), redo: vi.fn(() => true) }
  editor.ctx.set(editorHistoryCtx, other)
  expect(undo()).toBe(true)
  expect(redo()).toBe(true)
  expect(other.undo).toHaveBeenCalledOnce()
  expect(other.redo).toHaveBeenCalledOnce()
  expect(text()).toBe('AB')
})

it('has no history without the plugin', async () => {
  const { current } = await setup([])
  expect(current()).toBeNull()
})

it('starts a new undo step with closeGroup', async () => {
  const { type, undo, text, current } = await setup()
  type('B')
  type('C', current()!.closeGroup)
  expect(text()).toBe('ABC')
  undo()
  expect(text()).toBe('AB')
})

it('makes one undo step of the changes of a group, also after a long time', async () => {
  const { view, type, undo, text, current } = await setup()
  type('B')
  const group = current()!.startGroup()
  for (const char of 'CDE') {
    type(char, group.add)
    vi.advanceTimersByTime(700)
  }
  view.dispatch(group.end(view.state)!)
  type('F')
  expect(text()).toBe('ABCDEF')
  expect(undoDepth(view.state)).toBe(3)
  undo()
  expect(text()).toBe('ABCDE')
  undo()
  expect(text()).toBe('AB')
  undo()
  expect(text()).toBe('A')
})

it('ends a group when another one starts', async () => {
  const { view, type, undo, text, current } = await setup()
  const first = current()!.startGroup()
  type('B', first.add)
  const second = current()!.startGroup()
  type('C', second.add)
  expect(first.end(view.state)).toBeNull()
  type('D', second.add)
  undo()
  expect(text()).toBe('AB')
  undo()
  expect(text()).toBe('A')
})

it('ends the step of a group that an empty group replaced', async () => {
  const { view, type, undo, text, current } = await setup()
  type('B', current()!.startGroup().add)
  view.dispatch(current()!.startGroup().end(view.state)!)
  type('C')
  undo()
  expect(text()).toBe('AB')
})

it('leaves the undo step as it is when a group has no change', async () => {
  const { view, type, current } = await setup()
  type('B')
  expect(current()!.startGroup().end(view.state)).toBeNull()
  type('C')
  expect(undoDepth(view.state)).toBe(1)
})

it('does not end an open group with closeGroup', async () => {
  const { view, type, text, undo, current } = await setup()
  const group = current()!.startGroup()
  type('B', group.add)
  view.dispatch(current()!.closeGroup(view.state.tr))
  type('C', group.add)
  view.dispatch(group.end(view.state)!)
  type('D', current()!.closeGroup)
  undo()
  expect(text()).toBe('ABC')
  undo()
  expect(text()).toBe('A')
})
